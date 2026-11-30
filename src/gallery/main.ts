import "@fontsource-variable/ibm-plex-sans/index.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./gallery.css";
import type { FrameState, HalftoneEngine } from "./halftone/engine";
import type { ProjectSource } from "./halftone/gallery";
import { createPrintPicker, createRail, scrollForStop, type PrintPicker, type Rail } from "./controls";

const ENERGY_DECAY_PER_FRAME = 0.955;
const ENERGY_PER_PX = 0.0045;
const STOP_FOLLOW = 0.1; 
const DWELL = { start: 0.2, end: 0.8 } as const; 
const CAPTION_RANGE = 0.32; 

const root = document.documentElement;
const canvas = document.querySelector<HTMLCanvasElement>("#halftone");
const intro = document.querySelector<HTMLElement>(".intro");
const counter = document.querySelector<HTMLElement>("[data-counter]");
const projectEls = Array.from(document.querySelectorAll<HTMLElement>("[data-project]"));
const railEl = document.querySelector<HTMLElement>("[data-rail]");
const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

const pointer = { x: -9999, y: -9999, nx: 0, ny: 0, energy: 0 };
const LENS_EASE = 0.12;
let lens = 0;
let lensTarget = 0; 

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

function readProjects(): ProjectSource[] {
  return projectEls.map((el) => ({
    prints: Array.from(el.querySelectorAll<HTMLImageElement>("img[data-print]")).map((img) => ({
      src: img.currentSrc || img.src,
      aspect: Number(img.getAttribute("width")) / Number(img.getAttribute("height")) || 1.6,
    })),
  }));
}

function targetStop(): number {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  if (max <= 0) return 0;
  const segments = projectEls.length;
  const raw = Math.min(Math.max(window.scrollY / max, 0), 1) * segments;
  const index = Math.min(Math.floor(raw), segments - 1);
  return index + smoothstep(DWELL.start, DWELL.end, raw - index);
}

let lastActive = -2;
function activeFor(stop: number): number {
  const nearest = Math.round(stop);
  return Math.abs(stop - nearest) < CAPTION_RANGE ? nearest - 1 : -2;
}

function syncCaptions(stop: number): void {
  const active = activeFor(stop);
  if (active === lastActive) return;
  lastActive = active;

  intro?.classList.toggle("is-active", active === -1);
  projectEls.forEach((el, i) => {
    el.classList.toggle("is-active", i === active);
    el.setAttribute("aria-hidden", String(i !== active));
  });
  if (counter) {
    counter.textContent = active >= 0 ? `${String(active + 1).padStart(2, "0")} / ${String(projectEls.length).padStart(2, "0")}` : "";
  }
}

function trackPointer(): void {
  window.addEventListener(
    "pointermove",
    (event) => {
      const moved = pointer.x < -9000 ? 0 : Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y);
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.nx = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.ny = (event.clientY / window.innerHeight) * 2 - 1;
      pointer.energy = Math.min(1, pointer.energy + moved * ENERGY_PER_PX);
      lensTarget = event.pointerType === "mouse" ? 1 : 0;
    },
    { passive: true },
  );
  document.documentElement.addEventListener("pointerleave", () => (lensTarget = 0));
  window.addEventListener(
    "pointerdown",
    (event) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.energy = 1;
    },
    { passive: true },
  );
}


let focusByProject: readonly number[] = projectEls.map(() => 0);
let pickers: readonly (PrintPicker | null)[] = [];

function printCountOf(project: number): number {
  return projectEls[project]?.querySelectorAll("img[data-print]").length ?? 0;
}

function setFocus(engine: HalftoneEngine, project: number, print: number): void {
  const count = printCountOf(project);
  if (count === 0) return;
  const next = ((print % count) + count) % count;
  if (focusByProject[project] === next) return;
  focusByProject = focusByProject.map((value, i) => (i === project ? next : value));
  engine.focusPrint(project, next);
  pickers[project]?.setFocused(next);
}

function buildPickers(engine: HalftoneEngine): void {
  pickers = projectEls.map((el, project) => {
    const label = el.querySelector<HTMLElement>(".label");
    const images = Array.from(el.querySelectorAll<HTMLImageElement>("img[data-print]"));
    return label ? createPrintPicker(label, images, (print) => setFocus(engine, project, print)) : null;
  });
}

function trackPrintClicks(engine: HalftoneEngine): void {
  const overUi = (target: EventTarget | null): boolean =>
    target instanceof Element && target.closest("a, button, .label, .masthead, .rail") !== null;

  const swappableAt = (event: PointerEvent | MouseEvent): number => {
    if (lastActive < 0 || overUi(event.target)) return -1;
    const hit = engine.pick(event.clientX, event.clientY);
    if (!hit || hit.project !== lastActive || hit.print === focusByProject[hit.project]) return -1;
    return hit.print;
  };

  window.addEventListener("click", (event) => {
    const print = swappableAt(event);
    if (print >= 0) setFocus(engine, lastActive, print);
  });
  window.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType !== "mouse") return;
      root.classList.toggle("over-print", swappableAt(event) >= 0);
    },
    { passive: true },
  );
  window.addEventListener("keydown", (event) => {
    if (lastActive < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    setFocus(engine, lastActive, focusByProject[lastActive] + step);
  });
}

function buildRail(): Rail | null {
  if (!railEl) return null;
  const names = ["Intro", ...projectEls.map((el) => el.querySelector("h2")?.textContent?.trim() ?? "Project")];
  return createRail(railEl, names);
}

function startLoop(engine: HalftoneEngine, rail: Rail | null): void {
  let frameId = 0;
  let stop = targetStop();
  const start = performance.now();

  const tick = (): void => {
    const animate = !motionQuery.matches;
    const target = targetStop();
    stop = animate ? stop + (target - stop) * STOP_FOLLOW : target;
    lens = animate ? lens + (lensTarget - lens) * LENS_EASE : 0;
    if (Math.abs(target - stop) < 0.0005) stop = target;

    const frame: FrameState = {
      time: (performance.now() - start) / 1000,
      stop,
      pointer: animate ? pointer : { ...pointer, energy: 0, nx: 0, ny: 0 },
      lens,
      animate,
    };
    engine.render(frame);
    syncCaptions(stop);
    const active = activeFor(stop);
    rail?.update(stop, active >= -1 ? active + 1 : -1);
    pointer.energy *= ENERGY_DECAY_PER_FRAME;
    frameId = animate ? requestAnimationFrame(tick) : 0;
  };

  const redraw = (): void => {
    if (frameId === 0) tick();
  };
  window.addEventListener("scroll", redraw, { passive: true });
  window.addEventListener("resize", () => {
    engine.resize();
    redraw();
  });
  motionQuery.addEventListener("change", redraw);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    } else {
      redraw();
    }
  });

  tick();
}

function jumpToLinkedProject(): void {
  const slug = decodeURIComponent(window.location.hash.slice(1));
  const index = projectEls.findIndex((el) => el.dataset.slug === slug);
  if (index < 0) return;
  window.scrollTo({ top: scrollForStop(index + 1, projectEls.length), behavior: "auto" });
}

function fallBackToStatic(reason: unknown): void {
  root.classList.remove("gl");
  root.classList.add("no-gl");
  railEl?.setAttribute("hidden", "");
  projectEls.forEach((el) => el.removeAttribute("aria-hidden"));
  console.warn("Halftone renderer unavailable, showing the static page.", reason);
}

async function init(): Promise<void> {
  if (!canvas) return fallBackToStatic("Canvas element missing");

  let engine: HalftoneEngine;
  try {
    const { createHalftoneEngine } = await import("./halftone/engine");
    engine = createHalftoneEngine(canvas, readProjects());
  } catch (error: unknown) {
    return fallBackToStatic(error);
  }

  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    fallBackToStatic("WebGL context lost");
  });

  root.style.setProperty("--stops", String(projectEls.length + 1));
  root.classList.remove("no-gl");
  root.classList.add("gl");
  jumpToLinkedProject();
  trackPointer();
  buildPickers(engine);
  trackPrintClicks(engine);
  startLoop(engine, buildRail());
}

void init();
