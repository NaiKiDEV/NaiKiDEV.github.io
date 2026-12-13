import "@fontsource-variable/ibm-plex-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import { bindCodeBlocks } from "../../lib/copy";
import type { Instrument, InstrumentHost, Preset, Token } from "./types";

interface Data {
  slug: string;
  files: string[];
  sections: { id: string; preset?: Preset; focus?: string[] }[];
}

interface Editor {
  id: string;
  input: HTMLTextAreaElement;
  paint: HTMLElement;
  pre: HTMLElement;
  gutter: HTMLElement;
  marked: Set<number>;
}

const instruments = import.meta.glob<{ instrument: Instrument<Preset> }>("../*/instrument.ts");

function plain(text: string): Token[][] {
  return text.split("\n").map((line) => [{ text: line }]);
}

function boot(): void {
  const dataEl = document.getElementById("tl-data");
  const root = document.querySelector<HTMLElement>("[data-tool]");
  const output = document.querySelector<HTMLElement>("[data-output]");
  if (!dataEl || !root || !output) return;
  const data = JSON.parse(dataEl.textContent ?? "{}") as Data;
  bindCodeBlocks(root);

  const live = document.querySelector<HTMLElement>("[data-live]");
  const reset = document.querySelector<HTMLButtonElement>("[data-reset]");
  const tabs = [...document.querySelectorAll<HTMLButtonElement>("[data-tab]")];
  const sections = [...document.querySelectorAll<HTMLElement>(".tl-step[data-section]")];
  const editors = new Map<string, Editor>();
  for (const el of document.querySelectorAll<HTMLElement>("[data-file]")) {
    const input = el.querySelector<HTMLTextAreaElement>("[data-input]");
    const paint = el.querySelector<HTMLElement>("[data-paint]");
    const gutter = el.querySelector<HTMLElement>("[data-gutter]");
    const pre = paint?.parentElement;
    if (!input || !paint || !gutter || !pre) continue;
    editors.set(el.dataset.file ?? "", { id: el.dataset.file ?? "", input, paint, pre, gutter, marked: new Set() });
  }

  let instrument: Instrument<Preset> | null = null;
  let edited = false;
  let active = -2;
  let applied: Preset | null = null;

  const files = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [id, ed] of editors) out[id] = ed.input.value;
    return out;
  };

  function setEdited(on: boolean): void {
    edited = on;
    if (reset) reset.disabled = !on;
  }

  function escape(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function paintEditor(ed: Editor): void {
    const text = ed.input.value;
    const lines = instrument?.paint?.(ed.id, text) ?? plain(text);
    const marks = instrument?.gutter?.(ed.id) ?? {};
    ed.paint.innerHTML = lines
      .map((tokens, i) => {
        const body = tokens.map((t) => (t.kind ? `<span class="tk-${t.kind}">${escape(t.text)}</span>` : escape(t.text))).join("");
        return `<span class="tl-line${ed.marked.has(i + 1) ? " is-marked" : ""}">${body || " "}</span>`;
      })
      .join("");
    ed.gutter.innerHTML = lines
      .map((_, i) => {
        const mark = marks[i + 1];
        return `<span class="tl-num${ed.marked.has(i + 1) ? " is-marked" : ""}"${mark ? ` data-tone="${mark.tone}"` : ""}>${i + 1}</span>`;
      })
      .join("");
    sync(ed);
  }

  function sync(ed: Editor): void {
    ed.pre.scrollTop = ed.input.scrollTop;
    ed.pre.scrollLeft = ed.input.scrollLeft;
    ed.gutter.style.transform = `translateY(${-ed.input.scrollTop}px)`;
  }

  function paintAll(): void {
    for (const ed of editors.values()) paintEditor(ed);
  }

  function apply(preset: Preset): void {
    applied = preset;
    for (const [id, ed] of editors) {
      const text = preset.files[id];
      if (text !== undefined && ed.input.value !== text) {
        ed.input.value = text;
        ed.input.scrollTop = 0;
        ed.input.scrollLeft = 0;
      }
    }
    instrument?.apply(preset);
    paintAll();
  }

  const host: InstrumentHost = {
    output,
    panel: (id) => document.querySelector<HTMLElement>(`[data-panel="${CSS.escape(id)}"]`),
    files,
    edited: () => setEdited(true),
    refresh: paintAll,
    mark(file, lines) {
      const ed = editors.get(file);
      if (!ed) return;
      ed.marked = new Set(lines);
      paintEditor(ed);
      const first = Math.min(...lines);
      if (!Number.isFinite(first)) return;
      const lineHeight = parseFloat(getComputedStyle(ed.input).lineHeight) || 20;
      const top = (first - 1) * lineHeight;
      const bottom = (Math.max(...lines) - 1) * lineHeight;
      const view = ed.input.clientHeight - lineHeight * 2;
      if (top < ed.input.scrollTop || bottom > ed.input.scrollTop + view) {
        ed.input.scrollTop = Math.max(0, top - lineHeight * 2);
        sync(ed);
      }
    },
    announce(text) {
      if (live) live.textContent = text;
    },
  };

  let queued = 0;
  for (const ed of editors.values()) {
    ed.input.addEventListener("input", () => {
      setEdited(true);
      paintEditor(ed);
      cancelAnimationFrame(queued);
      queued = requestAnimationFrame(() => {
        instrument?.update(files());
        paintAll();
      });
    });
    ed.input.addEventListener("scroll", () => sync(ed), { passive: true });
  }

  function showTab(id: string): void {
    for (const t of tabs) t.setAttribute("aria-selected", String(t.dataset.tab === id));
    const tab = tabs.find((t) => t.dataset.tab === id);
    const bar = tab?.parentElement;
    if (tab && bar && bar.scrollWidth > bar.clientWidth) {
      const left = tab.offsetLeft - bar.offsetLeft;
      if (left < bar.scrollLeft || left + tab.offsetWidth > bar.scrollLeft + bar.clientWidth) {
        bar.scrollTo({ left: Math.max(0, left - 16) });
      }
    }
    for (const el of document.querySelectorAll<HTMLElement>("[data-file], [data-panel]")) {
      el.hidden = (el.dataset.file ?? el.dataset.panel) !== id;
    }
  }

  tabs.forEach((t, i) => {
    t.tabIndex = i === 0 ? 0 : -1;
    t.addEventListener("click", () => showTab(t.dataset.tab ?? ""));
    t.addEventListener("keydown", (event) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      const next = tabs[(i + step + tabs.length) % tabs.length];
      if (!next) return;
      for (const other of tabs) other.tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
      showTab(next.dataset.tab ?? "");
    });
  });

  function presetAt(index: number): Preset | null {
    for (let i = Math.max(0, index); i >= 0; i--) {
      const p = data.sections[i]?.preset;
      if (p) return p;
    }
    return data.sections.find((s) => s.preset)?.preset ?? null;
  }

  reset?.addEventListener("click", () => {
    const p = presetAt(active);
    setEdited(false);
    if (p) apply(p);
    host.announce("Reset");
  });

  for (const term of document.querySelectorAll<HTMLElement>(".tl-term")) {
    const ids = (term.dataset.term ?? "").split(",").map((s) => s.trim());
    const on = (): void => instrument?.focus?.(ids, true);
    const off = (): void => instrument?.focus?.(ids, false);
    term.addEventListener("pointerenter", on);
    term.addEventListener("pointerleave", off);
    term.addEventListener("focus", on);
    term.addEventListener("blur", off);
  }

  let focused: string[] = [];
  function enter(index: number): void {
    if (index === active) return;
    active = index;
    root!.classList.toggle("is-live", index >= 0);
    sections.forEach((s, i) => s.classList.toggle("is-active", i === index));
    if (focused.length) instrument?.focus?.(focused, false);
    const s = data.sections[index];
    focused = s?.focus ? [...s.focus] : [];
    const preset = index < 0 ? presetAt(0) : s?.preset;
    if (preset && !edited && preset !== applied) apply(preset);
    if (focused.length) instrument?.focus?.(focused, true);
  }

  let measureQueued = false;
  function measure(): void {
    measureQueued = false;
    const line = window.innerHeight * (window.innerWidth <= 1000 ? 0.78 : 0.45);
    let index = -1;
    sections.forEach((s, i) => {
      if (s.getBoundingClientRect().top < line) index = i;
    });
    const last = sections[sections.length - 1];
    if (last && last.getBoundingClientRect().bottom < line * 0.6) index = sections.length - 1;
    enter(index);
  }
  const queue = (): void => {
    if (measureQueued) return;
    measureQueued = true;
    requestAnimationFrame(measure);
  };

  paintAll();
  const loader = instruments[`../${data.slug}/instrument.ts`];
  void loader?.().then((m) => {
    instrument = m.instrument;
    instrument.mount(host);
    const p = presetAt(0);
    if (p) apply(p);
    active = -2;
    measure();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
  });
}

boot();
