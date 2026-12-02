import type { SceneSpec } from "../scene/types";

export type WindowId = "preview" | "editor" | "calls" | "layers" | "wire";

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
}

const HIGHLIGHT_MARGIN = 2;
const SCENES = import.meta.glob<{ scene: SceneSpec }>("../patterns/*/scene/index.ts");

export function readLessonData(): LessonData | null {
  try {
    return JSON.parse(document.querySelector("#lesson-data")?.textContent ?? "") as LessonData;
  } catch {
    return null;
  }
}

export function createEditor(root: HTMLElement): Editor {
  const code = root.querySelector<HTMLElement>("[data-code]");
  const pathEl = root.querySelector<HTMLElement>("[data-editor-path]");
  const panels = new Map(Array.from(root.querySelectorAll<HTMLElement>("[data-file-panel]")).map((el) => [el.dataset.filePanel ?? "", el]));
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-file]"));
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function open(path: string, lines: readonly [number, number][]): void {
    const panel = panels.get(path);
    if (!panel || !code) return;
    for (const [p, el] of panels) el.hidden = p !== path;
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.file === path));
    if (pathEl) pathEl.textContent = path;
    const rows = Array.from(panel.querySelectorAll<HTMLElement>(".line"));
    const lit = (n: number): boolean => lines.some(([a, b]) => n >= a && n <= b);
    rows.forEach((row, i) => row.classList.toggle("is-hl", lit(i + 1)));
    code.classList.toggle("has-hl", lines.length > 0);
    const first = lines.length > 0 ? Math.min(...lines.map(([a]) => a)) : 1;
    const target = rows[Math.max(first - 1 - HIGHLIGHT_MARGIN, 0)];
    code.scrollTo({ top: target ? target.offsetTop - 8 : 0, behavior: reducedMotion ? "auto" : "smooth" });
  }

  for (const b of buttons) b.addEventListener("click", () => open(b.dataset.file ?? "", []));
  return { open };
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
