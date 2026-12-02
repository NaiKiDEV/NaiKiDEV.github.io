import "@fontsource-variable/ibm-plex-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./workspace.css";
import { clearTraces, onTrace, setStep } from "./bus";
import { createEditor, readLessonData as readData, startLayers, type Mini, type WindowId } from "./windows";

const INTRO_FOCUS: readonly WindowId[] = ["preview", "editor", "calls", "layers"];
const NARROW_QUERY = "(max-width: 820px)";
function boot(): void {
  const root = document.querySelector<HTMLElement>("[data-workspace]");
  const data = readData();
  if (!root || !data) return;

  const windows = new Map(Array.from(root.querySelectorAll<HTMLElement>("[data-window]")).map((el) => [el.dataset.window as WindowId, el]));
  const captions = Array.from(root.querySelectorAll<HTMLElement>("[data-caption-layer]"));
  const progress = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-goto]"));
  const switches = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-show]"));
  const stops = Array.from(document.querySelectorAll<HTMLElement>(".stop"));
  const live = root.querySelector<HTMLElement>("[data-live]");
  const narrow = window.matchMedia(NARROW_QUERY);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const editor = createEditor(root);

  let mini: Mini | null = null;
  let current = -1;
  let shown: WindowId | null = null;

  function focusFor(stop: number): readonly WindowId[] {
    return stop === 0 ? INTRO_FOCUS : (data?.steps[stop - 1]?.focus ?? INTRO_FOCUS);
  }

  function showWindow(id: WindowId | null): void {
    shown = id;
    const visible = id ?? focusFor(current)[0];
    for (const [wid, el] of windows) el.classList.toggle("is-shown", wid === visible);
    for (const s of switches) s.setAttribute("aria-pressed", String(s.dataset.show === visible));
  }

  function apply(stop: number): void {
    if (!data || stop === current) return;
    const previous = current;
    current = stop;
    const step = stop === 0 ? null : data.steps[stop - 1];
    const focus = focusFor(stop);
    root?.setAttribute("data-primary", focus[0]);
    for (const [id, el] of windows) {
      el.classList.toggle("is-focused", focus.includes(id));
      el.classList.toggle("is-primary", stop !== 0 && id === focus[0]);
    }
    shown = null;
    showWindow(null);
    captions.forEach((el, i) => el.classList.toggle("is-shown", i === stop));
    progress.forEach((b, i) => {
      if (i === stop) b.setAttribute("aria-current", "step");
      else b.removeAttribute("aria-current");
      b.classList.toggle("is-done", i < stop);
    });
    if (step?.file) editor.open(step.file, step.lines);
    clearTraces();
    setStep(stop === 0 ? null : stop - 1, step?.play ?? null);
    mini?.setStep(stop === 0 ? null : stop - 1);
    if (live && previous !== -1) live.textContent = captions[stop]?.querySelector("h1, h2")?.textContent?.trim() ?? "";
  }

  function stopAt(): number {
    const h = window.innerHeight || 1;
    return Math.min(Math.max(Math.round(window.scrollY / h), 0), stops.length - 1);
  }

  let pending = false;
  window.addEventListener(
    "scroll",
    () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        apply(stopAt());
      });
    },
    { passive: true },
  );

  function goTo(stop: number): void {
    stops[stop]?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth" });
  }

  progress.forEach((b) => b.addEventListener("click", () => goTo(Number(b.dataset.goto))));
  switches.forEach((b) => b.addEventListener("click", () => showWindow(b.dataset.show as WindowId)));
  narrow.addEventListener("change", () => showWindow(shown));

  window.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable], .code")) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      goTo(Math.min(current + 1, stops.length - 1));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      goTo(Math.max(current - 1, 0));
    }
  });

  const first = data.steps.find((s) => s.file);
  if (first?.file) editor.open(first.file, []);
  apply(stopAt());

  void startLayers(root, data).then((started) => {
    mini = started;
    mini?.setStep(current <= 0 ? null : current - 1);
  });
  onTrace((trace) => mini?.pulse(trace.piece));
}

boot();
