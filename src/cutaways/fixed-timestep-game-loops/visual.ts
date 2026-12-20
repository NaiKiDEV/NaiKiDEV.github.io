import "./visual.css";
import type { Visual, VisualHost } from "../kit/types";
import { PATTERNS, STEPS, TICKS, VARIANTS, createLoop, type Loop, type Pattern, type StepId, type Variant } from "./loop.ts";
import type { LoopPreset } from "./preset.ts";
import { hash } from "./scene.ts";
import { TimelineView, type Lane } from "./timeline-view.ts";
import { WorldView } from "./world-view.ts";

const VARIANT_LABEL: Record<Variant, string> = {
  variable: "Variable",
  fixed: "Fixed",
  interpolated: "Interpolated",
  extrapolated: "Extrapolated",
  capped: "Capped",
};

const PATTERN_LABEL: Record<Pattern, string> = {
  "30": "30 fps",
  "60": "60 fps",
  "144": "144 fps",
  irregular: "Irregular",
  hitch: "Hitch",
  slow: "Slow steps",
};

const STEP_IDS = Object.keys(STEPS) as StepId[];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(cls: string, text: string): HTMLButtonElement {
  const b = el("button", cls, text);
  b.type = "button";
  return b;
}

function seconds(ticks: number): string {
  return `${(ticks / TICKS).toFixed(3)} s`;
}

function ms(ticks: number): string {
  const v = (ticks * 1000) / TICKS;
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ms`;
}

function group<T extends string>(label: string, ids: readonly T[], text: (id: T) => string): { row: HTMLElement; buttons: HTMLButtonElement[] } {
  const name = el("span", "ft-row-label", label);
  const tabs = el("div", "ft-tabs");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", label);
  const buttons = ids.map((id) => {
    const b = button("cw-tab", text(id));
    b.dataset.id = id;
    b.setAttribute("aria-pressed", "false");
    tabs.append(b);
    return b;
  });
  const row = el("div", "ft-row");
  row.append(name, tabs);
  return { row, buttons };
}

export function createLoopVisual(): Visual<LoopPreset> {
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let host: VisualHost | null = null;
  let variant: Variant = "fixed";
  let pattern: Pattern = "60";
  let stepId: StepId = "20";
  let states = false;
  let loop: Loop = createLoop(variant, pattern, stepId);
  let clock = 0;
  let target = 0;
  let playing = false;
  let onScreen = true;
  let raf = 0;
  let last = 0;
  let queued = 0;
  const tokens = new Set<string>();

  const root = el("div", "ft");
  const grid = el("div", "ft-grid");
  root.append(grid);

  const bar = el("div", "ft-bar");
  const play = button("cw-btn ft-play", "Play");
  const stepFrame = button("cw-btn", "Step frame");
  const clockOut = el("span", "ft-clock");
  clockOut.setAttribute("aria-live", "off");
  bar.append(play, stepFrame, clockOut);

  const controls = el("div", "ft-controls");
  const loopRow = group("Loop", VARIANTS, (v) => VARIANT_LABEL[v]);
  const patternRow = group("Frame times", PATTERNS, (p) => PATTERN_LABEL[p]);
  const stepRow = group("Step length", STEP_IDS, (s) => `${s} ms`);
  controls.append(loopRow.row, patternRow.row, stepRow.row);

  const worldBox = el("div", "ft-world");
  const worldCanvas = el("canvas", "ft-world-canvas");
  worldCanvas.setAttribute("role", "img");
  worldCanvas.setAttribute("aria-label", "World");
  worldBox.append(worldCanvas);

  const legend = el("div", "ft-legend");
  legend.setAttribute("aria-hidden", "true");
  const keyTrail = el("span", "ft-key ft-key-trail", "Recent steps");
  const keyPrev = el("span", "ft-key ft-key-prev", "Previous state");
  const keyCur = el("span", "ft-key ft-key-cur", "Current state");
  legend.append(keyTrail, keyPrev, keyCur);

  const timelineBox = el("div", "ft-timeline");
  const timelineCanvas = el("canvas", "ft-timeline-canvas");
  timelineCanvas.setAttribute("role", "img");
  timelineBox.append(timelineCanvas);

  const readout = el("div", "ft-readout");
  const cell = (label: string): HTMLElement => {
    const c = el("p", "ft-cell");
    const k = el("span", "ft-cell-label", label);
    const v = el("span", "ft-cell-value");
    c.append(k, " ", v);
    readout.append(c);
    return v;
  };
  const simOut = cell("Simulated");
  const droppedOut = cell("Dropped");
  const stateOut = cell("State");

  grid.append(bar, controls, worldBox, legend, timelineBox, readout);

  const worldView = new WorldView(worldCanvas);
  const timelineView = new TimelineView(timelineCanvas);

  function showStates(): boolean {
    return loop.fixed && (states || tokens.has("states"));
  }

  function render(): void {
    queued = 0;
    const latest = loop.frames[loop.frames.length - 1];
    const shown = showStates();
    worldView.draw({
      drawn: loop.drawn(),
      prev: shown ? loop.prev : null,
      cur: shown ? loop.cur : null,
      trail: loop.trail,
      focus: tokens,
    });
    const values: Record<Lane, string> = {
      frames: `delta ${latest ? ms(latest.delta) : "0.0 ms"}`,
      steps: `${latest ? latest.steps : 0} this frame`,
      acc: loop.fixed ? ms(loop.acc) : "not used",
      factor: loop.blends ? `factor ${loop.factor().toFixed(2)}` : "not used",
    };
    timelineView.draw({
      frames: loop.frames,
      step: loop.step,
      clock: Math.max(clock, loop.time),
      time: loop.time,
      acc: loop.acc,
      accumulates: loop.fixed,
      blends: loop.blends,
      values,
      focus: tokens,
    });
    clockOut.textContent = `Wall clock ${seconds(loop.time)}`;
    simOut.textContent = seconds(loop.sim);
    droppedOut.textContent = seconds(loop.dropped);
    stateOut.textContent = hash(loop.cur);
    play.textContent = playing ? "Pause" : "Play";
    play.setAttribute("aria-pressed", String(playing));
    for (const b of loopRow.buttons) b.setAttribute("aria-pressed", String(b.dataset.id === variant));
    for (const b of patternRow.buttons) b.setAttribute("aria-pressed", String(b.dataset.id === pattern));
    for (const b of stepRow.buttons) b.setAttribute("aria-pressed", String(b.dataset.id === stepId));
    root.classList.toggle("is-states", shown);
    root.classList.toggle("is-trail", tokens.has("trail"));
    timelineCanvas.setAttribute(
      "aria-label",
      `Timeline: frame ${loop.index}, ${values.steps}, accumulator ${values.acc}, interpolation ${values.factor}`,
    );
  }

  function queue(): void {
    if (!queued) queued = requestAnimationFrame(render);
  }

  function rebuild(to: number): void {
    loop = createLoop(variant, pattern, stepId);
    loop.runTo(to);
    clock = loop.time;
  }

  function tick(now: number): void {
    raf = 0;
    if (!playing || !onScreen || document.hidden) return;
    const elapsed = Math.min(100, Math.max(0, now - last));
    last = now;
    clock += (elapsed * TICKS) / 1000;
    loop.runTo(clock);
    render();
    raf = requestAnimationFrame(tick);
  }

  function run(): void {
    const active = playing && onScreen && !document.hidden;
    if (active && !raf) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
    if (!active && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  function setPlaying(on: boolean): void {
    playing = on;
    if (!on) target = clock;
    run();
    render();
  }

  function change(): void {
    rebuild(playing ? clock : target);
    render();
  }

  function apply(preset: LoopPreset): void {
    variant = preset.variant;
    pattern = preset.pattern;
    stepId = preset.step ?? "20";
    states = preset.states ?? false;
    target = Math.round(preset.at * TICKS);
    rebuild(target);
    playing = Boolean(preset.play) && !reduced;
    run();
    render();
  }

  play.addEventListener("click", () => setPlaying(!playing));
  stepFrame.addEventListener("click", () => {
    if (playing) setPlaying(false);
    loop.next();
    clock = loop.time;
    target = clock;
    render();
    host?.announce(`Frame ${loop.index}, ${loop.frames[loop.frames.length - 1]?.steps ?? 0} steps`);
  });
  for (const b of loopRow.buttons) {
    b.addEventListener("click", () => {
      variant = b.dataset.id as Variant;
      change();
    });
  }
  for (const b of patternRow.buttons) {
    b.addEventListener("click", () => {
      pattern = b.dataset.id as Pattern;
      change();
    });
  }
  for (const b of stepRow.buttons) {
    b.addEventListener("click", () => {
      stepId = b.dataset.id as StepId;
      change();
    });
  }

  return {
    mount(h) {
      host = h;
      h.root.append(root);
      const resize = (): void => {
        worldView.resize();
        timelineView.resize();
        render();
      };
      new ResizeObserver(resize).observe(root);
      new IntersectionObserver((entries) => {
        onScreen = entries.some((e) => e.isIntersecting);
        run();
      }).observe(root);
      document.addEventListener("visibilitychange", run);
      void document.fonts?.ready.then(queue);
      resize();
    },
    apply,
    focus(ids, on) {
      for (const id of ids) {
        if (on) tokens.add(id);
        else tokens.delete(id);
      }
      render();
    },
  };
}

export const visual = createLoopVisual();
