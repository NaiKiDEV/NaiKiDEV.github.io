import "@fontsource-variable/ibm-plex-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./code-page.css";
import { onTrace, setStep } from "./bus";
import { createEditor, prefersReducedMotion, readLessonData, startLayers, type Mini } from "./windows";

const SWAP_MS = 260;

function dock(root: HTMLElement): void {
  const docked = Array.from(root.querySelectorAll<HTMLElement>('[data-slot="dock"]'));
  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-dock]"));

  function show(id: string, from: HTMLButtonElement | null): void {
    const previous = docked.find((el) => el.classList.contains("is-docked"));
    const next = docked.find((el) => el.dataset.window === id);
    if (!next || next === previous) return;
    for (const el of docked) el.classList.toggle("is-docked", el === next);
    for (const tab of tabs) tab.setAttribute("aria-pressed", String(tab.dataset.dock === id));
    if (from) next.querySelector<HTMLButtonElement>(`[data-dock="${id}"]`)?.focus({ preventScroll: true });
    if (prefersReducedMotion()) return;
    previous?.animate([{ opacity: 1, visibility: "visible" }, { opacity: 0, visibility: "visible" }], { duration: SWAP_MS * 0.7, easing: "ease-out" });
    next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: SWAP_MS, easing: "ease-out" });
  }

  for (const tab of tabs) tab.addEventListener("click", () => show(tab.dataset.dock ?? "", tab));
}

function boot(): void {
  const root = document.querySelector<HTMLElement>("[data-code-page]");
  const data = readLessonData();
  if (!root || !data) return;
  createEditor(root);
  dock(root);
  let mini: Mini | null = null;
  void startLayers(root, data).then((started) => {
    mini = started;
    mini?.setStep(null);
  });
  onTrace((trace) => mini?.pulse(trace.piece));
  const demo = data.steps.find((s) => s.play)?.play ?? null;
  if (demo) setStep(null, demo);
}

boot();
