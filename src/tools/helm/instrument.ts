import "./instrument.css";
import type { GutterMark, Instrument, InstrumentHost, Token } from "../kit/types";
import { TEMPLATE_FILES, VALUE_FILES, run, type Result, type Row } from "./model";
import type { HelmPreset, View } from "./project";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function paintYamlLine(line: string): Token[] {
  const tokens: Token[] = [];
  let rest = line;
  const key = /^(\s*(?:- )*)([^\s#'"][^:#]*?|"[^"]*"|'[^']*')(:)(?=\s|$)/.exec(rest);
  if (key) {
    if (key[1]) tokens.push({ text: key[1] });
    tokens.push({ text: key[2] ?? "", kind: "key" });
    tokens.push({ text: ":" });
    rest = rest.slice(key[0].length);
  }
  const re = /("(?:[^"\\]|\\.)*"?|'(?:[^']|'')*'?)|((?:^|\s)#.*$)/g;
  let last = 0;
  for (const m of rest.matchAll(re)) {
    const at = m.index ?? 0;
    if (at > last) tokens.push({ text: rest.slice(last, at) });
    tokens.push({ text: m[0], kind: m[1] ? "str" : "comment" });
    last = at + m[0].length;
  }
  if (last < rest.length) tokens.push({ text: rest.slice(last) });
  return tokens;
}

function paintYaml(text: string): Token[][] {
  return text.split("\n").map(paintYamlLine);
}

const KEYWORD = /^(if|else|end|range|with|define|template|include|block|break|continue)$/;

function paintTemplate(text: string): Token[][] {
  return text.split("\n").map((line) => {
    const tokens: Token[] = [];
    let last = 0;
    for (const m of line.matchAll(/\{\{.*?(\}\}|$)/g)) {
      const at = m.index ?? 0;
      if (at > last) tokens.push(...paintYamlLine(line.slice(last, at)));
      const action = m[0];
      if (/^\{\{-?\s*\/\*/.test(action)) tokens.push({ text: action, kind: "comment" });
      else {
        for (const part of action.match(/"(?:[^"\\]|\\.)*"?|`[^`]*`?|[A-Za-z_][\w]*|[^"`A-Za-z_]+/g) ?? []) {
          if (part.startsWith('"') || part.startsWith("`")) tokens.push({ text: part, kind: "str" });
          else if (KEYWORD.test(part)) tokens.push({ text: part, kind: "key" });
          else tokens.push({ text: part, kind: "var" });
        }
      }
      last = at + action.length;
    }
    if (last < line.length) tokens.push(...paintYamlLine(line.slice(last)));
    return tokens;
  });
}

function summary(r: Result): string {
  const lines = r.error.replace(/^Error: /, "").split("\n").filter((l) => l.trim());
  const last = (lines[lines.length - 1] ?? "").trim();
  if (r.stage === "yaml" && r.error.includes("yaml: ")) return `invalid YAML, ${r.error.slice(r.error.indexOf("yaml: ") + 6)}`;
  const m = /^(?:execution|parse) error at \([^)]*\): (.*)$/.exec(last) ?? /> ?: (?:error calling \w+: )?(.*)$/.exec(last);
  return m ? (m[1] ?? last) : last;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

function createInstrument(): Instrument<HelmPreset> {
  let host: InstrumentHost | null = null;
  let files: Record<string, string> = {};
  let command = "";
  let view: View = "manifest";
  let current: Result | null = null;
  let focusIds: string[] = [];
  let failed = false;
  let pinned = false;

  const head = el("div", "hm-head");
  const cmd = el("textarea", "hm-cmd");
  cmd.rows = 2;
  cmd.spellcheck = false;
  cmd.setAttribute("autocapitalize", "off");
  cmd.setAttribute("autocomplete", "off");
  cmd.setAttribute("aria-label", "Command");
  const views = el("div", "hm-views");
  views.setAttribute("role", "group");
  views.setAttribute("aria-label", "Output");
  const valuesBtn = el("button", "tl-tab", "Merged values");
  valuesBtn.type = "button";
  const manifestBtn = el("button", "tl-tab", "Rendered manifest");
  manifestBtn.type = "button";
  views.append(valuesBtn, manifestBtn);
  head.append(cmd, views);

  const body = el("div", "hm-body");
  const notices = el("div", "hm-notices");
  const rows = el("div", "hm-rows");
  rows.setAttribute("role", "list");
  rows.setAttribute("aria-label", "Merged values");
  const manifest = el("pre", "hm-manifest");
  const manifestCode = el("code");
  manifest.append(manifestCode);
  body.append(notices, rows, manifest);

  const foot = el("dl", "tl-readouts hm-foot");
  const readout = (label: string): HTMLElement => {
    foot.append(el("dt", "", label));
    const dd = el("dd");
    foot.append(dd);
    return dd;
  };
  const layersOut = readout("Values from");
  const releaseOut = readout("Release");
  const resultOut = readout("Result");

  function setView(next: View): void {
    view = next;
    valuesBtn.setAttribute("aria-pressed", String(view === "values"));
    manifestBtn.setAttribute("aria-pressed", String(view === "manifest"));
    rows.hidden = view !== "values";
    manifest.hidden = view !== "manifest";
    body.scrollTop = 0;
    renderNotices();
    revealProblem();
  }

  function renderNotices(): void {
    const r = current;
    const frag = document.createDocumentFragment();
    if (r) {
      for (const w of r.warnings) frag.append(el("p", "hm-warn", w));
      const showError = r.error && (view === "manifest" || r.stage === "command" || r.stage === "values");
      if (showError) frag.append(el("p", "hm-error", r.error));
    }
    notices.replaceChildren(frag);
  }

  function renderRows(list: readonly Row[]): void {
    const frag = document.createDocumentFragment();
    for (const r of list) {
      const row = el("div", "hm-row");
      row.setAttribute("role", "listitem");
      row.dataset.state = r.state;
      row.dataset.path = r.path;
      row.dataset.note = String(Boolean(r.note));
      const text = el("span", "hm-text", r.text);
      text.style.paddingLeft = `${r.depth * 2}ch`;
      row.append(text, el("span", "hm-src", r.src), el("span", "hm-note", r.note));
      row.title = [r.text, r.detail, r.note].filter(Boolean).join("\n");
      frag.append(row);
    }
    rows.replaceChildren(frag);
  }

  function renderManifest(r: Result): void {
    const frag = document.createDocumentFragment();
    const text = r.manifest.replace(/\n$/, "");
    text.split("\n").forEach((line, i) => {
      const span = el("span", "hm-line");
      if (r.problem && i + 1 === r.problem) span.classList.add("is-problem");
      for (const t of line.startsWith("# Source:") ? [{ text: line, kind: "comment" as const }] : paintYamlLine(line)) {
        if (t.kind) span.append(el("span", `tk-${t.kind}`, t.text));
        else span.append(t.text);
      }
      if (!line) span.append(" ");
      frag.append(span);
    });
    manifestCode.replaceChildren(frag);
  }

  function render(): void {
    const r = run(files, command);
    current = r;
    renderRows(r.rows);
    renderManifest(r);
    renderNotices();
    layersOut.textContent = r.layers.length ? r.layers.join(", ") : "none";
    layersOut.title = layersOut.textContent;
    releaseOut.textContent = r.release ? `${r.release.name} in ${r.release.namespace}, revision ${r.release.revision}, ${r.release.mode}` : "none";
    const ok = !r.error;
    resultOut.textContent = ok ? (r.kinds.length ? r.kinds.join(", ") : "no manifests") : summary(r);
    resultOut.title = r.error || resultOut.textContent;
    resultOut.dataset.error = String(!ok);
    if (!ok !== failed) host?.announce(ok ? "Renders" : summary(r));
    failed = !ok;
    applyFocus(true);
    host?.refresh();
    revealProblem();
  }

  function revealProblem(): void {
    if (view !== "manifest") return;
    const line = manifestCode.querySelector<HTMLElement>(".is-problem");
    if (!line) return;
    const top = line.offsetTop;
    if (top < body.scrollTop || top > body.scrollTop + body.clientHeight - line.offsetHeight) body.scrollTop = Math.max(0, top - body.clientHeight / 2);
  }

  function applyFocus(on: boolean): void {
    if (!current) return;
    for (const row of rows.querySelectorAll<HTMLElement>(".hm-row.is-focus")) row.classList.remove("is-focus");
    const ids = on ? focusIds : [];
    rows.classList.toggle("has-focus", ids.some((id) => id.startsWith("value:")));
    const marks: Record<string, number[]> = {};
    for (const id of ids) {
      const at = id.indexOf(":");
      const kind = id.slice(0, at);
      const value = id.slice(at + 1);
      if (kind === "value") {
        const match = (p: string): boolean => p === value || p.startsWith(`${value}.`) || p.startsWith(`${value}[`);
        for (const row of rows.querySelectorAll<HTMLElement>(".hm-row")) if (match(row.dataset.path ?? "")) row.classList.add("is-focus");
        for (const file of VALUE_FILES) {
          for (const [p, line] of current.lines[file] ?? []) if (match(p)) (marks[file] ??= []).push(line);
        }
      } else if (kind === "tpl") {
        const re = new RegExp(`(^|[^\\w.])${escapeRe(value)}($|[^\\w])`);
        for (const file of TEMPLATE_FILES) {
          (files[file] ?? "").split("\n").forEach((line, i) => {
            if (line.includes("{{") && re.test(line)) (marks[file] ??= []).push(i + 1);
          });
        }
      }
    }
    if (pinned && ids.length === 0) {
      for (const [file, lines] of Object.entries(current.marks)) {
        for (const [line, tone] of Object.entries(lines)) if (tone === "error") (marks[file] ??= []).push(Number(line));
      }
    }
    for (const file of [...VALUE_FILES, ...TEMPLATE_FILES]) host?.mark(file, marks[file] ?? []);
    const first = rows.querySelector<HTMLElement>(".hm-row.is-focus");
    if (first && view === "values") {
      const top = first.offsetTop;
      if (top < body.scrollTop || top > body.scrollTop + body.clientHeight - first.offsetHeight) body.scrollTop = Math.max(0, top - body.clientHeight / 3);
    }
  }

  cmd.addEventListener("input", () => {
    pinned = false;
    command = cmd.value;
    host?.edited();
    render();
  });
  valuesBtn.addEventListener("click", () => setView("values"));
  manifestBtn.addEventListener("click", () => setView("manifest"));

  return {
    mount(h) {
      host = h;
      h.output.replaceChildren(head, body, foot);
    },
    apply(preset) {
      files = { ...preset.files };
      command = preset.command;
      pinned = true;
      if (cmd.value !== command) cmd.value = command;
      render();
      setView(preset.view);
      const changed = rows.querySelector<HTMLElement>(".hm-row:is([data-state=\"set\"], [data-state=\"over\"], [data-state=\"removed\"])");
      if (changed && view === "values") body.scrollTop = Math.max(0, changed.offsetTop - body.clientHeight / 4);
      const tab = document.querySelector<HTMLButtonElement>(`[data-tab="${CSS.escape(preset.tab)}"]`);
      if (tab && tab.getAttribute("aria-selected") !== "true") tab.click();
    },
    update(next) {
      pinned = false;
      files = { ...files, ...next };
      render();
    },
    gutter(file) {
      const marks = current?.marks[file] ?? {};
      const out: Record<number, GutterMark> = {};
      for (const [line, tone] of Object.entries(marks)) out[Number(line)] = { tone };
      return out;
    },
    paint(file, text) {
      return file.endsWith(".tpl") || file === "deployment.yaml" ? paintTemplate(text) : paintYaml(text);
    },
    focus(ids, on) {
      focusIds = on ? [...ids] : [];
      applyFocus(on);
    },
  };
}

export const instrument = createInstrument();
