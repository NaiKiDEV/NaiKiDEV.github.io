import { bindCopy } from "../../lib/copy.ts";
import { button, el } from "./dom.ts";
import { SLOTS } from "./history-layout.ts";
import { Legend } from "./legend.ts";
import { VIEWS, type View } from "./project.ts";
import type { Surface } from "./surface.ts";

export const VIEW_LABEL: Readonly<Record<View, string>> = {
  values: "Merged values",
  manifest: "Rendered manifest",
  indent: "Indentation",
  revisions: "Revisions",
};

export interface Handlers {
  readonly type: () => void;
  readonly run: () => void;
  readonly open: (view: View) => void;
  readonly pick: (revision: number) => void;
  readonly copy: () => string;
}

export interface Report {
  readonly view: View;
  readonly release: string;
  readonly result: string;
  readonly error: string;
  readonly warnings: readonly string[];
  readonly stores: boolean;
  readonly label: string;
  readonly words: string;
}

export interface SlotLabel {
  readonly number: number;
  readonly text: string;
  readonly name: string;
}

export class Shell {
  readonly root = el("div", "hm");
  readonly command = el("textarea", "hm-cmd");
  readonly runButton = button("tl-btn tl-btn-small hm-run", "Run");
  readonly legend = new Legend();
  private readonly surface: Surface;
  private readonly tabs = new Map<View, HTMLButtonElement>();
  private readonly slots = el("div", "hm-slots");
  private readonly slotButtons: HTMLButtonElement[];
  private readonly message = el("div", "hm-message");
  private readonly tip = el("div", "hm-tip");
  private readonly words = el("div", "hm-words");
  private readonly release = el("dd");
  private readonly result = el("dd");
  private said = "";
  private tipText = "";
  private tipSize = { w: 0, h: 0 };

  constructor(surface: Surface, on: Handlers) {
    this.surface = surface;
    const head = el("div", "hm-head");
    const { command } = this;
    command.rows = 1;
    command.spellcheck = false;
    command.setAttribute("autocapitalize", "off");
    command.setAttribute("autocomplete", "off");
    command.setAttribute("aria-label", "Command");
    command.addEventListener("input", on.type);
    command.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      if (!this.runButton.disabled) on.run();
    });
    this.runButton.addEventListener("click", on.run);
    head.append(command, this.runButton);

    const bar = el("div", "hm-bar");
    const views = el("div", "hm-views");
    views.setAttribute("role", "group");
    views.setAttribute("aria-label", "Output");
    for (const v of VIEWS) {
      const b = button("tl-tab", VIEW_LABEL[v]);
      b.addEventListener("click", () => on.open(v));
      this.tabs.set(v, b);
      views.append(b);
    }
    const copy = button("hm-copy", "");
    copy.append(el("span", "hm-copy-idle", "Copy"), el("span", "hm-copy-done", "Copied"));
    bindCopy(copy, on.copy);
    bar.append(views, copy);

    this.slots.setAttribute("role", "group");
    this.slots.setAttribute("aria-label", "Revisions");
    this.slotButtons = Array.from({ length: SLOTS }, () => {
      const b = button("tl-tab hm-slot", "");
      b.addEventListener("click", () => on.pick(Number(b.dataset.number)));
      this.slots.append(b);
      return b;
    });
    this.revisions([], 0);
    surface.space.append(this.slots);

    this.message.hidden = true;
    this.tip.dataset.floating = "";
    this.tip.setAttribute("aria-hidden", "true");
    this.tip.hidden = true;
    surface.root.append(this.words, this.message, this.tip);

    const foot = el("dl", "tl-readouts hm-foot");
    foot.append(el("dt", undefined, "Release"), this.release, el("dt", undefined, "Result"), this.result);
    this.root.append(head, bar, surface.root, this.legend.root, foot);
  }

  report(r: Report): void {
    this.release.textContent = r.release;
    this.release.title = r.release;
    this.result.textContent = r.result;
    this.result.title = r.error || r.result;
    this.result.dataset.error = String(r.error !== "");
    this.runButton.disabled = !r.stores;
    for (const [v, b] of this.tabs) b.setAttribute("aria-pressed", String(v === r.view));
    this.slots.dataset.shown = String(r.view === "revisions");
    const said = [...r.warnings, r.error].join("\n");
    if (said !== this.said) {
      this.said = said;
      this.message.replaceChildren(...r.warnings.map((w) => el("p", "hm-warn", w)), ...(r.error ? [el("p", "hm-error", r.error)] : []));
      this.message.hidden = this.message.childElementCount === 0;
      this.surface.inset = this.message.offsetHeight;
      this.surface.fit();
    }
    this.surface.canvas.setAttribute("aria-label", r.label);
    this.surface.scroller.setAttribute("aria-label", VIEW_LABEL[r.view]);
    if (this.words.textContent !== r.words) this.words.textContent = r.words;
  }

  revisions(labels: readonly SlotLabel[], selected: number): void {
    this.slotButtons.forEach((b, i) => {
      const l = labels[i];
      b.dataset.unused = String(!l);
      b.disabled = !l;
      b.textContent = l?.text ?? "0";
      b.dataset.number = String(l?.number ?? 0);
      b.setAttribute("aria-label", l?.name ?? "No revision");
      b.setAttribute("aria-pressed", String(l !== undefined && l.number === selected));
    });
  }

  showTip(lines: readonly string[], x: number, y: number): void {
    if (lines.length === 0) {
      this.hideTip();
      return;
    }
    const { tip, surface } = this;
    const text = lines.join("\n");
    if (tip.hidden || text !== this.tipText) {
      this.tipText = text;
      tip.replaceChildren(...lines.map((l) => el("span", undefined, l)));
      tip.hidden = false;
      this.tipSize = { w: tip.offsetWidth, h: tip.offsetHeight };
    }
    const { w, h } = this.tipSize;
    const left = Math.max(0, Math.min(x + 14, surface.width - w));
    const top = y + 18 + h > surface.height ? Math.max(0, y - h - 12) : y + 18;
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  waiting(on: boolean): void {
    this.root.dataset.waiting = String(on);
  }

  readonly hideTip = (): void => {
    this.tip.hidden = true;
  };
}
