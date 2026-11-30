
import "@fontsource-variable/ibm-plex-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./scene.css";
import "../components/scene/scene-labels.css";
import { SCENES } from "../scenes";
import { createOverlay } from "./overlay";
import type { PageData } from "./types";

function readData(): PageData | null {
  try {
    return JSON.parse(document.querySelector("#scene-data")?.textContent ?? "") as PageData;
  } catch {
    return null;
  }
}

function highlightDrawing(root: HTMLElement, touches: readonly string[] | null): void {
  const svg = root.querySelector<SVGElement>(".fallback .diagram");
  if (!svg) return;
  const touched = new Set(touches ?? []);
  svg.classList.toggle("is-focused", touches !== null);
  svg.querySelectorAll<SVGElement>("[data-node]").forEach((n) => n.classList.toggle("on", touched.has(n.dataset.node ?? "")));
  svg.querySelectorAll<SVGElement>("[data-from]").forEach((e) => {
    e.classList.toggle("on", touched.has(e.dataset.from ?? "") && touched.has(e.dataset.to ?? ""));
  });
}

function fallBack(root: HTMLElement): void {
  root.classList.add("no-gl");
  const overlay = createOverlay(root);
  const decisions = readData()?.decisions ?? [];
  const touches = (index: number | null): string[] | null => (index === null ? null : (decisions[index]?.touches ?? []));
  let open: number | null = null;
  const setChapter = (index: number | null): void => {
    open = index;
    overlay.setChapter(index);
    highlightDrawing(root, touches(index));
  };
  overlay.onChapter(setChapter);
  overlay.onChapterPreview((index) => highlightDrawing(root, touches(index ?? open)));
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && open !== null) setChapter(null);
  });
}

function canRunScene(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return false;
    const ok = gl.getExtension("EXT_color_buffer_float") !== null || gl.getExtension("EXT_color_buffer_half_float") !== null;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

async function boot(): Promise<void> {
  const root = document.querySelector<HTMLElement>("[data-scene]");
  const canvas = document.querySelector<HTMLCanvasElement>("#scene");
  const dataEl = document.querySelector<HTMLScriptElement>("#scene-data");
  if (!root || !canvas || !dataEl) return;
  const load = SCENES[root.dataset.scene ?? ""];
  if (!load || !canRunScene()) {
    fallBack(root);
    return;
  }
  try {
    const data = readData();
    if (!data) throw new Error("the page's scene data is missing or malformed");
    const [spec, { runScene }] = await Promise.all([load(), import("./runtime")]);
    runScene(root, canvas, spec, data);
    root.addEventListener("scene:lost", () => fallBack(root), { once: true });
  } catch (error: unknown) {
    fallBack(root);
    console.error("The 3D scene could not start; showing the flat drawing instead.", error);
  }
}

void boot();
