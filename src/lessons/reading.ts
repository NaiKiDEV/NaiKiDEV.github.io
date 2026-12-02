import "@fontsource-variable/ibm-plex-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./article.css";
import { clearTraces, onTrace, setStep } from "./bus";
import { createEditor, readLessonData, startLayers, type Mini, type StepData, type WindowId } from "./windows";

const INTRO_FOCUS: readonly WindowId[] = ["layers", "preview"];
const READ_LINE = 0.45;

function boot(): void {
  const root = document.querySelector<HTMLElement>("[data-read]");
  const stage = document.querySelector<HTMLElement>("[data-stage]");
  const data = readLessonData();
  if (!root || !stage || !data) return;

  const windows = new Map(Array.from(stage.querySelectorAll<HTMLElement>("[data-window]")).map((el) => [el.dataset.window as WindowId, el]));
  const sections = Array.from(root.querySelectorAll<HTMLElement>("[data-section]"));
  const replay = stage.querySelector<HTMLButtonElement>("[data-replay]");
  const live = document.querySelector<HTMLElement>("[data-live]");
  const editor = createEditor(stage);

  let mini: Mini | null = null;
  let current = -1;

  const stepAt = (section: number): StepData | null => (section === 0 ? null : (data.steps[section - 1] ?? null));

  function place(a: WindowId, b: WindowId | null): void {
    for (const [id, el] of windows) {
      el.classList.toggle("slot-a", id === a);
      el.classList.toggle("slot-b", id === b);
      el.classList.toggle("is-primary", id === a);
    }
    stage?.classList.toggle("is-single", b === null);
  }

  function announce(section: number): void {
    const step = stepAt(section);
    setStep(section === 0 ? null : section - 1, step?.play ?? null);
  }

  function apply(section: number): void {
    if (section === current) return;
    const first = current === -1;
    current = section;
    const step = stepAt(section);
    const focus = step?.focus ?? INTRO_FOCUS;
    place(focus[0], focus[1] ?? null);
    sections.forEach((el, i) => el.classList.toggle("is-active", i === section));
    if (step?.file) editor.open(step.file, step.lines);
    if (replay) replay.hidden = !step?.play;
    clearTraces();
    announce(section);
    mini?.setStep(section === 0 ? null : section - 1);
    if (live && !first) live.textContent = sections[section]?.querySelector("h1, h2")?.textContent?.trim() ?? "";
  }

  function sectionAtReadLine(): number {
    const line = window.innerHeight * READ_LINE;
    let found = 0;
    sections.forEach((el, i) => {
      if (el.getBoundingClientRect().top <= line) found = i;
    });
    return found;
  }

  let pending = false;
  const onScroll = (): void => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      apply(sectionAtReadLine());
    });
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);

  replay?.addEventListener("click", () => {
    clearTraces();
    announce(current);
  });

  root.querySelectorAll<HTMLButtonElement>("[data-open-file]").forEach((button) => {
    button.addEventListener("click", () => {
      const path = button.dataset.openFile ?? "";
      const lines = JSON.parse(button.dataset.lines ?? "[]") as [number, number][];
      const step = stepAt(current);
      const other = step?.focus.find((id) => id !== "editor") ?? "preview";
      place("editor", other);
      editor.open(path, lines);
    });
  });

  root.querySelectorAll<HTMLElement>("[data-term]").forEach((term) => {
    const pulse = (): void => mini?.pulse(term.dataset.term ?? "");
    term.addEventListener("pointerenter", pulse);
    term.addEventListener("focus", pulse);
  });

  apply(sectionAtReadLine());
  void startLayers(stage, data).then((started) => {
    mini = started;
    mini?.setStep(current <= 0 ? null : current - 1);
  });
  onTrace((trace) => mini?.pulse(trace.piece));
}

boot();
