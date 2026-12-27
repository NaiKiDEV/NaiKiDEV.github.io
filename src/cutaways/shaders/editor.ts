import type { ShaderFile } from "./preset.ts";
import type { Message } from "./program.ts";
import { tokenize } from "./wgsl.ts";

interface Pane {
  readonly id: string;
  readonly label: string;
  readonly box: HTMLElement;
  readonly input: HTMLTextAreaElement;
  readonly paint: HTMLElement;
  readonly pre: HTMLElement;
  readonly gutter: HTMLElement;
  readonly tab: HTMLButtonElement;
  locked: boolean;
  code: string;
  marked: Set<number>;
  hinted: Set<number>;
  errors: Map<number, string>;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function escape(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function blockLines(code: string, text: string): number[] {
  const lines = code.split("\n");
  const start = lines.findIndex((l) => l.includes(text));
  if (start < 0) return [];
  const out = [start + 1];
  let depth = 0;
  let opened = false;
  for (let i = start; i < lines.length; i++) {
    for (const ch of lines[i]!) {
      if (ch === "{") {
        depth++;
        opened = true;
      } else if (ch === "}") depth--;
    }
    if (i > start) out.push(i + 1);
    if (opened && depth <= 0) break;
    if (!opened && i > start + 3) return [start + 1];
  }
  return opened ? out : [start + 1];
}

export class CodePanel {
  readonly root: HTMLElement;
  readonly reset: HTMLButtonElement;
  onInput: (() => void) | null = null;
  onReset: (() => void) | null = null;
  private readonly tabs: HTMLElement;
  private readonly title: HTMLElement;
  private readonly desk: HTMLElement;
  private readonly errorsBox: HTMLElement;
  private panes: Pane[] = [];
  private live = false;
  private behind = true;
  private waiting = false;
  private current = "";

  constructor() {
    this.root = el("div", "shd-code");
    const head = el("div", "shd-code-head");
    this.tabs = el("div", "shd-files");
    this.tabs.setAttribute("role", "tablist");
    this.tabs.setAttribute("aria-label", "Shader files");
    this.title = el("span", "shd-label");
    this.reset = el("button", "shd-reset", "Reset");
    this.reset.type = "button";
    this.reset.disabled = true;
    this.reset.addEventListener("click", () => this.onReset?.());
    head.append(this.title, this.tabs, this.reset);
    this.desk = el("div", "shd-desk");
    this.errorsBox = el("div", "shd-errors");
    this.errorsBox.setAttribute("aria-live", "polite");
    this.root.append(head, this.desk, this.errorsBox);
  }

  private build(files: readonly ShaderFile[]): void {
    this.desk.replaceChildren();
    this.tabs.replaceChildren();
    this.panes = files.map((f, i) => {
      const box = el("div", "shd-file");
      box.id = `shd-file-${f.id}`;
      box.setAttribute("role", "tabpanel");
      const gutterBox = el("div", "shd-gutter");
      gutterBox.setAttribute("aria-hidden", "true");
      const gutter = el("div", "shd-gutter-lines");
      gutterBox.append(gutter);
      const codeBox = el("div", "shd-text");
      const pre = el("pre", "shd-paint");
      pre.setAttribute("aria-hidden", "true");
      const paint = el("code");
      pre.append(paint);
      const input = el("textarea", "shd-input");
      input.spellcheck = false;
      input.setAttribute("autocapitalize", "off");
      input.setAttribute("autocomplete", "off");
      input.setAttribute("autocorrect", "off");
      input.wrap = "off";
      input.setAttribute("aria-label", `${f.label} WGSL`);
      codeBox.append(pre, input);
      box.append(gutterBox, codeBox);
      const tab = el("button", "cw-tab", f.label);
      tab.type = "button";
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", box.id);
      tab.addEventListener("click", () => this.show(f.id));
      this.tabs.append(tab);
      this.desk.append(box);
      const pane: Pane = { id: f.id, label: f.label, box, input, paint, pre, gutter, tab, locked: false, code: f.code, marked: new Set(), hinted: new Set(), errors: new Map() };
      input.addEventListener("input", () => {
        pane.code = input.value;
        this.paintPane(pane);
        this.onInput?.();
      });
      input.addEventListener("scroll", () => this.sync(pane), { passive: true });
      input.addEventListener("keydown", (event) => {
        if (event.key !== "Tab" || pane.locked || event.shiftKey) return;
        event.preventDefault();
        const s = input.selectionStart;
        input.setRangeText("  ", s, input.selectionEnd, "end");
        input.dispatchEvent(new Event("input"));
      });
      if (i === 0) this.current = f.id;
      return pane;
    });
    this.root.classList.toggle("has-tabs", files.length > 1);
    this.title.textContent = files.length === 1 ? files[0]!.label : "";
  }

  setFiles(files: readonly ShaderFile[]): void {
    const same = files.length === this.panes.length && files.every((f, i) => this.panes[i]!.id === f.id && this.panes[i]!.label === f.label);
    if (!same) this.build(files);
    files.forEach((f, i) => {
      const pane = this.panes[i]!;
      pane.locked = Boolean(f.locked);
      pane.input.readOnly = pane.locked;
      pane.box.classList.toggle("is-locked", pane.locked);
      pane.tab.title = pane.locked ? "Read only" : "";
      pane.code = f.code;
      pane.marked = new Set();
      pane.errors = new Map();
    });
    if (!this.panes.some((p) => p.id === this.current)) this.current = this.panes[0]?.id ?? "";
    const editable = files.find((f) => !f.locked);
    if (!same && editable) this.current = editable.id;
    this.show(this.current);
    this.paintAll();
  }

  files(): { id: string; code: string }[] {
    return this.panes.map((p) => ({ id: p.id, code: p.code }));
  }

  setLive(on: boolean): void {
    this.live = on;
    if (on && this.behind) this.paintAll();
  }

  show(id: string): void {
    this.current = id;
    for (const p of this.panes) {
      const on = p.id === id;
      p.box.hidden = !on;
      p.tab.setAttribute("aria-selected", String(on));
      p.tab.tabIndex = on ? 0 : -1;
    }
  }

  private sync(p: Pane): void {
    p.pre.scrollTop = p.input.scrollTop;
    p.pre.scrollLeft = p.input.scrollLeft;
    p.gutter.style.transform = `translateY(${-p.input.scrollTop}px)`;
  }

  private paintPane(p: Pane): void {
    if (!this.live) {
      this.behind = true;
      this.later();
      return;
    }
    if (p.input.value !== p.code) {
      p.input.value = p.code;
      p.input.scrollTop = 0;
      p.input.scrollLeft = 0;
    }
    const lines = tokenize(p.input.value);
    p.paint.innerHTML = lines
      .map((tokens, i) => {
        const n = i + 1;
        const body = tokens.map((t) => (t.kind ? `<span class="wg-${t.kind}">${escape(t.text)}</span>` : escape(t.text))).join("");
        const cls = `shd-line${p.marked.has(n) ? " is-marked" : ""}${p.hinted.has(n) ? " is-hinted" : ""}${p.errors.has(n) ? " is-error" : ""}`;
        return `<span class="${cls}">${body || " "}</span>`;
      })
      .join("");
    p.gutter.innerHTML = lines
      .map((_, i) => {
        const n = i + 1;
        const cls = `shd-num${p.marked.has(n) || p.hinted.has(n) ? " is-marked" : ""}${p.errors.has(n) ? " is-error" : ""}`;
        return `<span class="${cls}">${n}</span>`;
      })
      .join("");
    this.sync(p);
  }

  private later(): void {
    if (this.waiting) return;
    this.waiting = true;
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 400));
    idle(() => {
      this.waiting = false;
      if (this.live || !this.behind) return;
      this.live = true;
      this.paintAll();
      this.live = false;
    });
  }

  paintAll(): void {
    this.behind = false;
    for (const p of this.panes) this.paintPane(p);
    if (!this.live) return;
    const p = this.panes.find((x) => x.id === this.current);
    const lines = p ? [...(p.errors.size ? p.errors.keys() : p.marked)] : [];
    if (p && lines.length) this.reveal(p, lines);
  }

  private reveal(p: Pane, lines: readonly number[]): void {
    if (!this.live) return;
    const first = Math.min(...lines);
    if (!Number.isFinite(first)) return;
    const lineHeight = parseFloat(getComputedStyle(p.input).lineHeight) || 18;
    const top = (first - 1) * lineHeight;
    const bottom = Math.max(...lines) * lineHeight;
    const view = p.input.clientHeight;
    if (top < p.input.scrollTop || bottom > p.input.scrollTop + view) {
      p.input.scrollTop = Math.max(0, Math.min(top - lineHeight, bottom - view + lineHeight * 0.5));
      this.sync(p);
    }
  }

  markBlock(text: string | undefined): void {
    for (const p of this.panes) p.marked = new Set();
    if (text) {
      for (const p of this.panes) {
        const lines = blockLines(p.code, text);
        if (!lines.length) continue;
        p.marked = new Set(lines);
        this.show(p.id);
        this.paintPane(p);
        this.reveal(p, lines);
        return;
      }
    }
    this.paintAll();
  }

  hint(text: string, on: boolean): boolean {
    let found = false;
    for (const p of this.panes) {
      const lines = new Set<number>();
      if (on) {
        p.code.split("\n").forEach((l, i) => {
          if (l.includes(text)) lines.add(i + 1);
        });
      }
      p.hinted = lines;
      if (lines.size && !found) {
        found = true;
        this.show(p.id);
        this.paintPane(p);
        this.reveal(p, [...lines]);
      } else this.paintPane(p);
    }
    return found;
  }

  showErrors(errors: readonly Message[], note = ""): void {
    for (const p of this.panes) p.errors = new Map();
    for (const e of errors) {
      const p = this.panes.find((x) => x.id === e.file);
      if (p && e.line > 0 && !p.errors.has(e.line)) p.errors.set(e.line, e.text);
    }
    const shown = errors.slice(0, 2).map((e) => {
      const where = e.line > 0 ? `Line ${e.line}${this.panes.length > 1 ? ` of ${this.panes.find((p) => p.id === e.file)?.label ?? ""}` : ""}: ` : "";
      return `${where}${e.text}`;
    });
    if (errors.length > 2) shown[1] = `${shown[1]} (${errors.length - 2} more)`;
    this.errorsBox.replaceChildren(...shown.map((s) => el("p", "shd-error", s)));
    if (!errors.length && note) this.errorsBox.replaceChildren(el("p", "shd-ok", note));
    this.root.classList.toggle("has-errors", errors.length > 0);
    this.paintAll();
    const first = errors.find((e) => e.line > 0);
    const pane = first ? this.panes.find((p) => p.id === first.file) : null;
    if (pane && first) {
      this.show(pane.id);
      this.reveal(pane, [first.line]);
    }
  }
}
