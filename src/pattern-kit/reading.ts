import "@fontsource-variable/ibm-plex-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./article.css";
import { clearTraces, getLesson, onTrace, setStep } from "./bus";
import { createSlots } from "./slots";
import { activeSection, onStageOpen, openStage, readingLine } from "../lib/stage";
import { createEditor, prefersReducedMotion, readLessonData, startLayers, type Editor, type Mini, type StepData, type WindowId } from "./windows";

const READ_LINE = 0.45;
const SETTLE_MS = 180;
const JUMP_LINE = 0.2;

interface Rail {
  setActive(section: number): void;
  setProgress(position: number): void;
}

function createRail(stage: HTMLElement, sections: readonly HTMLElement[]): Rail {
  const ticks = Array.from(stage.querySelectorAll<HTMLButtonElement>("[data-goto]"));
  const fill = stage.querySelector<HTMLElement>("[data-rail-fill]");
  const last = Math.max(sections.length - 1, 1);

  for (const tick of ticks) {
    tick.addEventListener("click", () => {
      const target = sections[Number(tick.dataset.goto)];
      if (!target) return;
      const top = Number(tick.dataset.goto) === 0 ? 0 : target.getBoundingClientRect().top + window.scrollY - window.innerHeight * JUMP_LINE;
      window.scrollTo({ top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    });
  }

  return {
    setActive(section) {
      ticks.forEach((tick, i) => {
        if (i === section) tick.setAttribute("aria-current", "step");
        else tick.removeAttribute("aria-current");
        tick.classList.toggle("is-past", i < section);
      });
    },
    setProgress(position) {
      fill?.style.setProperty("transform", `scaleY(${Math.min(Math.max(position / last, 0), 1)})`);
    },
  };
}

function linkTerms(root: HTMLElement, editor: Editor, pulse: (piece: string) => void): void {
  for (const term of root.querySelectorAll<HTMLElement>(".term")) {
    const on = (): void => {
      if (term.dataset.term) pulse(term.dataset.term);
      if (term.dataset.token) term.classList.toggle("is-found", editor.mark(term.dataset.token) > 0);
    };
    const off = (): void => {
      term.classList.remove("is-found");
      if (term.dataset.token) editor.mark(null);
    };
    term.addEventListener("pointerenter", on);
    term.addEventListener("focus", on);
    term.addEventListener("pointerleave", off);
    term.addEventListener("blur", off);
    term.addEventListener("click", openStage);
  }
}

function boot(): void {
  const root = document.querySelector<HTMLElement>("[data-read]");
  const stage = document.querySelector<HTMLElement>("[data-stage]");
  const frame = stage?.querySelector<HTMLElement>(".stage-frame");
  const data = readLessonData();
  if (!root || !stage || !frame || !data) return;
  const introFocus = data.introFocus;

  const narrow = window.matchMedia("(max-width: 1000px)");
  const windows = new Map(Array.from(frame.querySelectorAll<HTMLElement>("[data-window]")).map((el) => [el.dataset.window as WindowId, el]));
  const sections = Array.from(root.querySelectorAll<HTMLElement>("[data-section]"));
  const replay = stage.querySelector<HTMLButtonElement>("[data-replay]");
  const views = Array.from(stage.querySelectorAll<HTMLButtonElement>("[data-view]"));
  const live = document.querySelector<HTMLElement>("[data-live]");
  const editor = createEditor(frame);
  const slots = createSlots(frame, [...windows.values()]);
  const rail = createRail(stage, sections);

  let mini: Mini | null = null;
  let current = -1;
  let committed = -1;
  let settleTimer = 0;
  let slotA: WindowId | null = null;
  let slotB: WindowId | null = null;

  const stepAt = (section: number): StepData | null => (section === 0 ? null : (data.steps[section - 1] ?? null));

  function hasData(id: WindowId, step: StepData | null): boolean {
    if (id !== "calls" && id !== "wire") return true;
    if (step?.play) return true;
    const { traces } = getLesson();
    return id === "wire" ? traces.some((t) => t.http) : traces.length > 0;
  }

  function choose(focus: readonly WindowId[], step: StepData | null): WindowId[] {
    const picked: WindowId[] = [];
    for (const id of focus) {
      if (picked.length === 2) break;
      if (!windows.has(id) || picked.includes(id)) continue;
      if (hasData(id, step)) {
        picked.push(id);
        continue;
      }
      const stand = (["editor", "preview", "layers"] as const).find((alt) => windows.has(alt) && !picked.includes(alt) && !focus.includes(alt));
      if (stand) picked.push(stand);
    }
    return picked;
  }

  function place(a: WindowId, b: WindowId | null, primary: WindowId = a): void {
    const keep = b !== null && !narrow.matches && (slotA === b || slotB === a);
    const top = keep ? b : a;
    const bottom = keep ? a : b;
    slotA = top;
    slotB = bottom;
    slots(() => {
      for (const [id, el] of windows) {
        el.classList.toggle("slot-a", id === top);
        el.classList.toggle("slot-b", id === bottom);
        el.classList.toggle("is-primary", id === primary);
      }
      frame?.classList.toggle("is-single", bottom === null);
      frame?.classList.toggle("is-low", bottom !== null && primary === bottom);
    });
    for (const view of views) view.setAttribute("aria-pressed", String(view.dataset.view === primary));
  }

  function announce(section: number): void {
    const step = stepAt(section);
    setStep(section === 0 ? null : section - 1, step?.play ?? null);
  }

  function commit(section: number): void {
    if (section === committed) return;
    committed = section;
    const step = stepAt(section);
    const [a, b = null] = choose(step?.focus ?? introFocus, step);
    if (a) place(a, b);
    if (step?.file) editor.open(step.file, step.lines);
    if (replay) replay.disabled = !step?.play;
    stage?.classList.toggle("has-play", Boolean(step?.play));
    if (step?.play) clearTraces();
    announce(section);
    mini?.setStep(section === 0 ? null : section - 1);
  }

  function apply(section: number): void {
    if (section === current) return;
    const first = current === -1;
    current = section;
    sections.forEach((el, i) => el.classList.toggle("is-active", i === section));
    rail.setActive(section);
    if (live && !first) live.textContent = sections[section]?.querySelector("h1, h2")?.textContent?.trim() ?? "";
    window.clearTimeout(settleTimer);
    if (first) commit(section);
    else settleTimer = window.setTimeout(() => commit(current), SETTLE_MS);
  }

  function read(): void {
    const found = Math.max(activeSection(sections, current), 0);
    const box = sections[found]?.getBoundingClientRect();
    const fraction = box ? Math.min(Math.max((readingLine(READ_LINE) - box.top) / Math.max(box.height, 1), 0), 1) : 0;
    apply(found);
    rail.setProgress(found + fraction);
  }

  let pending = false;
  const onScroll = (): void => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      read();
    });
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);

  function playAgain(): void {
    clearTraces();
    announce(current);
  }

  replay?.addEventListener("click", playAgain);
  onStageOpen(() => {
    if (stepAt(current)?.play) playAgain();
  });

  for (const view of views) {
    const id = view.dataset.view as WindowId;
    view.addEventListener("click", () => {
      const other = [slotA, slotB].find((slot) => slot !== null && slot !== id) ?? null;
      place(id, other);
    });
  }

  root.querySelectorAll<HTMLButtonElement>("[data-open-file]").forEach((button) => {
    button.addEventListener("click", () => {
      const path = button.dataset.openFile ?? "";
      const lines = JSON.parse(button.dataset.lines ?? "[]") as [number, number][];
      const step = stepAt(current);
      const other = step?.focus.find((id) => id !== "editor") ?? "preview";
      place("editor", windows.has(other) ? other : null);
      editor.open(path, lines);
      openStage();
    });
  });

  linkTerms(root, editor, (piece) => mini?.pulse(piece));

  root.classList.add("is-live");
  read();
  void startLayers(frame, data).then((started) => {
    mini = started;
    mini?.setStep(current <= 0 ? null : current - 1);
  });
  onTrace((trace) => window.setTimeout(() => mini?.pulse(trace.piece), Math.max(trace.shown - performance.now(), 0)));
}

boot();
