const narrow = window.matchMedia("(max-width: 1000px)");
const openers = new Set<() => void>();

function parts(): { stage: HTMLElement; toggle: HTMLButtonElement } | null {
  const stage = document.querySelector<HTMLElement>("aside[data-stage]");
  const toggle = document.querySelector<HTMLButtonElement>("[data-stage-toggle]");
  return stage && toggle ? { stage, toggle } : null;
}

let open = false;

function sync(): void {
  const p = parts();
  if (!p) return;
  const shown = open && narrow.matches;
  p.stage.classList.toggle("is-open", shown);
  p.stage.inert = narrow.matches && !open;
  p.toggle.setAttribute("aria-expanded", String(shown));
  document.documentElement.classList.toggle("has-stage-open", shown);
}

function setOpen(next: boolean): void {
  if (open === next) return;
  open = next;
  sync();
  if (open && narrow.matches) for (const fn of openers) fn();
}

/** On narrow screens the stage is a panel that starts closed; on wide ones it is always in view. */
export function stageVisible(): boolean {
  return !narrow.matches || open;
}

export function openStage(): void {
  if (narrow.matches) setOpen(true);
}

export function onStageOpen(fn: () => void): void {
  openers.add(fn);
}

export function bindStage(): void {
  const p = parts();
  if (!p) return;
  p.toggle.addEventListener("click", () => setOpen(!open));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !open || !narrow.matches || e.defaultPrevented) return;
    if (p.stage.contains(document.activeElement)) p.toggle.focus();
    setOpen(false);
  });
  narrow.addEventListener("change", sync);
  sync();
}

/** The height a section's top has to pass to become the active one. clientHeight ignores the phone's collapsing URL bar. */
export function readingLine(wide: number): number {
  return narrow.matches ? document.documentElement.clientHeight * 0.5 : window.innerHeight * wide;
}

export function atPageEnd(): boolean {
  const el = document.documentElement;
  return narrow.matches && window.scrollY > 0 && window.scrollY + window.innerHeight >= el.scrollHeight - 4;
}

/** With the phone panel open, the line sits in the text that is still visible above it. */
function visibleLine(): number {
  const line = readingLine(0.45);
  const p = open && narrow.matches ? parts() : null;
  if (!p) return line;
  const top = p.toggle.getBoundingClientRect().top - p.stage.offsetHeight;
  return Math.min(line, Math.max(80, top * 0.75));
}

export function activeSection(sections: readonly HTMLElement[], current = -1): number {
  if (atPageEnd()) return sections.length - 1;
  const line = visibleLine();
  let index = -1;
  sections.forEach((s, i) => {
    if (s.getBoundingClientRect().top < line) index = i;
  });
  const last = sections[sections.length - 1];
  if (last && last.getBoundingClientRect().bottom < line * 0.6) index = sections.length - 1;
  const held = current > index ? sections[current] : undefined;
  if (held && held.getBoundingClientRect().top < readingLine(0.45)) return current;
  return index;
}
