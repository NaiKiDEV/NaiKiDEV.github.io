import type { SceneSpec } from "../scene/types";
import { tokenStarts } from "./tokens";
import { bindCopy } from "../lib/copy";

export type WindowId = "preview" | "editor" | "calls" | "layers" | "wire" | "panel";

export interface StepData {
  focus: WindowId[];
  file: string | null;
  lines: [number, number][];
  play: string | null;
  touches: string[];
}

export interface LessonData {
  slug: string;
  labels: { id: string; text: string }[];
  parts: { id: string; label: string }[];
  windows: WindowId[];
  introFocus: WindowId[];
  steps: StepData[];
}

export interface Mini {
  setStep(index: number | null): void;
  pulse(pieceId: string): void;
  dispose(): void;
}

export interface Editor {
  open(path: string, lines: readonly [number, number][]): void;
  mark(term: string | null): number;
}

const HIGHLIGHT_MARGIN = 2;
const FADE_IN_MS = 260;
const FADE_OUT_MS = 180;
const SWEEP_STAGGER_MS = 16;
const SWEEP_STAGGER_LIMIT = 14;
const PEEK_DELAY_MS = 140;
const MARK = "lesson-term";
const SCENES = import.meta.glob<{ scene: SceneSpec }>("../patterns/*/scene/index.ts");

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function readLessonData(): LessonData | null {
  try {
    return JSON.parse(document.querySelector("#lesson-data")?.textContent ?? "") as LessonData;
  } catch {
    return null;
  }
}

function ranges(panel: HTMLElement, term: string): Range[] {
  const found: Range[] = [];
  for (const line of panel.querySelectorAll<HTMLElement>(".line")) {
    const text = line.textContent ?? "";
    const starts = tokenStarts(text, term);
    if (starts.length === 0) continue;
    const nodes: { node: Text; from: number }[] = [];
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let offset = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const node = n as Text;
      nodes.push({ node, from: offset });
      offset += node.data.length;
    }
    const locate = (at: number): [Text, number] | null => {
      const hit = nodes.findLast((entry) => entry.from <= at);
      return hit ? [hit.node, at - hit.from] : null;
    };
    for (const start of starts) {
      const a = locate(start);
      const b = locate(start + term.length - 1);
      if (!a || !b) continue;
      const range = document.createRange();
      range.setStart(a[0], a[1]);
      range.setEnd(b[0], b[1] + 1);
      found.push(range);
    }
  }
  return found;
}

function isInView(panel: HTMLElement, range: Range): boolean {
  const box = range.getBoundingClientRect();
  const view = panel.getBoundingClientRect();
  return box.top >= view.top && box.bottom <= view.bottom;
}

export function createEditor(root: HTMLElement): Editor {
  const code = root.querySelector<HTMLElement>("[data-code]");
  const pathEl = root.querySelector<HTMLElement>("[data-editor-path]");
  const panels = new Map(Array.from(root.querySelectorAll<HTMLElement>("[data-file-panel]")).map((el) => [el.dataset.filePanel ?? "", el]));
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-file]"));
  const highlights = "highlights" in CSS ? CSS.highlights : null;
  let current = Array.from(panels).find(([, el]) => el.classList.contains("is-open"))?.[0] ?? "";
  let peek: { panel: HTMLElement; top: number } | null = null;
  let peekTimer = 0;
  const copy = root.querySelector<HTMLButtonElement>(".win-copy");
  if (copy) bindCopy(copy, () => panels.get(current)?.querySelector("code")?.textContent ?? "");

  function fade(panel: HTMLElement, from: number, to: number, duration: number): void {
    panel.animate(
      [
        { opacity: from, visibility: "visible", transform: from < to ? "translateY(4px)" : "none" },
        { opacity: to, visibility: "visible", transform: "none" },
      ],
      { duration, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
    );
  }

  function sweep(panel: HTMLElement, lines: readonly [number, number][]): HTMLElement | null {
    const rows = Array.from(panel.querySelectorAll<HTMLElement>(".line"));
    const lit = (n: number): boolean => lines.some(([a, b]) => n >= a && n <= b);
    for (const row of rows) row.classList.remove("is-hl");
    void panel.offsetWidth;
    let order = 0;
    rows.forEach((row, i) => {
      if (!lit(i + 1)) return;
      row.style.setProperty("--sweep-delay", `${Math.min(order, SWEEP_STAGGER_LIMIT) * SWEEP_STAGGER_MS}ms`);
      row.classList.add("is-hl");
      order += 1;
    });
    panel.classList.toggle("has-hl", lines.length > 0);
    const first = lines.length > 0 ? Math.min(...lines.map(([a]) => a)) : 1;
    return rows[Math.max(first - 1 - HIGHLIGHT_MARGIN, 0)] ?? null;
  }

  function open(path: string, lines: readonly [number, number][]): void {
    const panel = panels.get(path);
    if (!panel || !code) return;
    const reduced = prefersReducedMotion();
    const previous = panels.get(current);
    const switching = previous !== panel;
    mark(null);
    current = path;
    for (const [p, el] of panels) el.classList.toggle("is-open", p === path);
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.file === path));
    if (pathEl) pathEl.textContent = path;
    const target = sweep(panel, lines);
    const top = target && lines.length > 0 ? target.offsetTop - 8 : 0;
    panel.scrollTo({ top, behavior: reduced || switching ? "auto" : "smooth" });
    if (!switching || reduced) return;
    if (previous) fade(previous, 1, 0, FADE_OUT_MS);
    fade(panel, 0, 1, FADE_IN_MS);
  }

  function clearMarks(): void {
    window.clearTimeout(peekTimer);
    highlights?.delete(MARK);
    for (const b of buttons) b.classList.remove("has-match");
    if (peek) {
      peek.panel.scrollTo({ top: peek.top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
      peek = null;
    }
  }

  function mark(term: string | null): number {
    clearMarks();
    const panel = panels.get(current);
    if (!term || !panel) return 0;
    let named = 0;
    for (const b of buttons) {
      const path = b.dataset.file ?? "";
      const other = panels.get(path);
      const isFile = path === term || path.endsWith(`/${term}`);
      if (isFile) named += 1;
      if (isFile || (other && other !== panel && tokenStarts(other.textContent ?? "", term).length > 0)) b.classList.add("has-match");
    }
    const found = ranges(panel, term);
    if (found.length === 0) return named;
    highlights?.set(MARK, new Highlight(...found));
    if (!found.some((r) => isInView(panel, r))) {
      peekTimer = window.setTimeout(() => {
        const row = found[0]?.startContainer.parentElement?.closest<HTMLElement>(".line");
        if (!row) return;
        peek = { panel, top: panel.scrollTop };
        const top = row.offsetTop - panel.clientHeight / 2 + row.offsetHeight / 2;
        panel.scrollTo({ top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
      }, PEEK_DELAY_MS);
    }
    return found.length;
  }

  for (const b of buttons) b.addEventListener("click", () => open(b.dataset.file ?? "", []));
  return { open, mark };
}

export async function startLayers(root: HTMLElement, data: LessonData): Promise<Mini | null> {
  const body = root.querySelector<HTMLElement>("[data-layers]");
  const canvas = root.querySelector<HTMLCanvasElement>("[data-layers-canvas]");
  if (!body || !canvas) return null;
  try {
    const [{ runMini }, { canRunScene }] = await Promise.all([import("../scene/mini/runtime"), import("../scene/quality")]);
    const load = SCENES[`../patterns/${data.slug}/scene/index.ts`];
    if (!load || !canRunScene()) throw new Error("no scene for this lesson, or WebGL is unavailable");
    const { scene: spec } = await load();
    const mini = runMini(body, canvas, spec, data.steps.map((s) => s.touches), data.labels);
    body.addEventListener("mini:lost", () => body.classList.add("no-gl"), { once: true });
    return mini;
  } catch (error: unknown) {
    body.classList.add("no-gl");
    console.error("The layers window could not start its 3D view; showing the flat drawing instead.", error);
    return null;
  }
}
