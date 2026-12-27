import { canRunScene } from "../../scene/quality";
import type { ScreenInsets } from "../../scene/types";
import { createFlatView } from "./flat";
import { formatPeople } from "./format";
import { createReadouts } from "./readouts";
import type { Sim } from "./sim";
import type { Drawing, Stage, SystemDef } from "./types";
import type { View } from "./view";
import { createWarmer, type VariantName } from "./warm";

const AUTO_AFTER = 6;
const READ_EVERY = 0.25;
const DESCRIBE_EVERY = 4;
const MAX_DT = 1 / 15;
const NARROW = 820;
const GAP = 16;
const HAND_OVER = { built: 0.95, changed: 0.3, still: 0 };
const SETTLED = 3;
const WARM_MS = { waiting: 9, ahead: 2.5 };

interface Dom {
  stage: HTMLElement;
  canvas: HTMLCanvasElement;
  flat: SVGSVGElement;
  lede: HTMLElement;
  dock: HTMLElement;
  legend: HTMLElement;
  range: HTMLInputElement;
  live: HTMLElement;
  header: HTMLElement | null;
  layers: HTMLElement[];
  stops: HTMLButtonElement[];
  tags: Map<string, HTMLElement>;
}

function must<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`the systems page is missing ${selector}`);
  return el;
}

function readDom(root: HTMLElement): Dom {
  return {
    stage: must<HTMLElement>(root, "[data-view]"),
    canvas: must<HTMLCanvasElement>(root, "[data-canvas]"),
    flat: must<SVGSVGElement>(root, "[data-flat]"),
    lede: must<HTMLElement>(root, "[data-lede]"),
    dock: must<HTMLElement>(root, "[data-dock]"),
    legend: must<HTMLElement>(root, "[data-legend]"),
    range: must<HTMLInputElement>(root, "[data-range]"),
    live: must<HTMLElement>(root, "[data-live]"),
    header: root.querySelector<HTMLElement>("[data-site]"),
    layers: [...root.querySelectorAll<HTMLElement>("[data-stage]")],
    stops: [...root.querySelectorAll<HTMLButtonElement>("[data-go]")],
    tags: new Map([...root.querySelectorAll<HTMLElement>("[data-tag]")].map((el) => [el.dataset.tag ?? "", el])),
  };
}

function measureInsets(dom: Dom): ScreenInsets {
  if (window.innerWidth <= NARROW) return { left: GAP / 2, right: GAP / 2, top: GAP / 2, bottom: GAP / 2 };
  const host = dom.stage.getBoundingClientRect();
  const lede = dom.lede.getBoundingClientRect();
  const dock = dom.dock.getBoundingClientRect();
  const legend = dom.legend.getBoundingClientRect();
  const header = dom.header?.getBoundingClientRect().bottom ?? 0;
  const across = dock.left > lede.right;
  return {
    left: (across ? lede.right : Math.max(lede.right, dock.right)) - host.left + GAP * 2,
    right: across ? host.right - dock.left + GAP * 1.5 : GAP * 1.75,
    top: header - host.top + GAP * 0.75,
    bottom: host.bottom - legend.top + GAP * 0.5,
  };
}

async function createView(root: HTMLElement, dom: Dom, drawing: Drawing, insets: () => ScreenInsets, build3d: (() => Promise<View>) | null): Promise<View> {
  if (build3d) {
    try {
      return await build3d();
    } catch (error: unknown) {
      console.error("The 3D drawing could not start; showing the flat plan instead.", error);
    }
  }
  root.classList.add("no-gl");
  return createFlatView({ svg: dom.flat, drawing, tags: dom.tags, insets });
}

export interface ViewHost {
  canvas: HTMLCanvasElement;
  tags: ReadonlyMap<string, HTMLElement>;
  insets: () => ScreenInsets;
}

const STEP_KEYS: Readonly<Record<string, number | "first" | "last">> = {
  ArrowRight: 1,
  ArrowUp: 1,
  PageUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
  PageDown: -1,
  Home: "first",
  End: "last",
};

export async function startSystem<Setup>(root: HTMLElement, def: SystemDef<Setup>, build3d: ((host: ViewHost) => Promise<View>) | null, reducedMotion: boolean): Promise<() => void> {
  const dom = readDom(root);
  const insets = (): ScreenInsets => measureInsets(dom);
  const view = await createView(root, dom, def.drawing, insets, build3d && canRunScene() ? () => build3d({ canvas: dom.canvas, tags: dom.tags, insets }) : null);
  const readouts = createReadouts(root, def, dom.tags);
  const warmer = createWarmer(def);
  let sim: Sim | null = null;
  let handOver = 0;
  let rendered = 0;

  const state = { stage: 0, variant: "after" as VariantName, auto: 0 };
  const stageAt = (i: number): Stage<Setup> => def.stages[Math.min(Math.max(i, 0), def.stages.length - 1)];
  const setupOf = (stage: Stage<Setup>, variant: VariantName): Setup => (variant === "before" && stage.before ? stage.before.setup : stage.after.setup);

  function attach(): void {
    const warmed = warmer.take(state.stage, state.variant);
    sim = warmed.sim;
    warmer.want(state.stage, state.variant);
    view.attach(sim);
    view.setHot(readouts.update(warmed.seen));
    describe();
  }

  function read(): void {
    if (sim) view.setHot(readouts.update(sim.snapshot()));
  }

  function describe(): void {
    const present = new Set(def.model.layout(setupOf(stageAt(state.stage), state.variant)).pieces);
    dom.canvas.setAttribute("aria-label", readouts.describe(present));
  }

  const stopAt = (dom.range.dataset.stopAt ?? "").split(",").map(Number);
  const nearest = (fraction: number): number =>
    stopAt.reduce((best, at, i) => (Math.abs(at - fraction) < Math.abs((stopAt[best] ?? 0) - fraction) ? i : best), 0);

  function syncStop(): void {
    const at = stopAt[state.stage] ?? 0;
    root.style.setProperty("--stop-at", String(at));
    dom.range.value = String(Math.round(at * Number(dom.range.max)));
  }

  function apply(added: readonly string[], stepped: boolean): void {
    const stage = stageAt(state.stage);
    const setup = setupOf(stage, state.variant);
    readouts.setSetup(setup, stage.people);
    warmer.want(state.stage, state.variant);
    if (sim) view.detach();
    sim = null;
    view.show({
      step: state.stage,
      layout: def.model.layout(setup),
      variants: [stage.after, ...(stage.before ? [stage.before] : [])].map((v) => def.model.layout(v.setup)),
      counts: def.model.counts(setup, stage.people),
      added,
    });
    view.setHot(new Set());
    handOver = reducedMotion || rendered === 0 ? HAND_OVER.still : added.length > 0 || stepped ? HAND_OVER.built : HAND_OVER.changed;
    dom.layers.forEach((layer, i) => {
      const on = i === state.stage;
      layer.classList.toggle("is-shown", on);
      layer.inert = !on;
    });
    const layer = dom.layers[state.stage];
    layer?.querySelectorAll<HTMLButtonElement>("[data-variant]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.variant === state.variant));
      b.classList.toggle("is-counting", b.dataset.variant === "after" && state.auto > 0);
    });
    dom.stops.forEach((b, i) => b.classList.toggle("is-current", i === state.stage));
    syncStop();
    dom.range.setAttribute("aria-valuetext", `${formatPeople(stage.people)} people, ${stage.title}`);
  }

  function go(index: number): void {
    const next = Math.min(Math.max(index, 0), def.stages.length - 1);
    if (next === state.stage) return;
    state.stage = next;
    const stage = stageAt(next);
    state.variant = stage.before ? "before" : "after";
    state.auto = stage.before ? AUTO_AFTER : 0;
    apply([], true);
    dom.live.textContent = `${stage.title}, ${formatPeople(stage.people)} people`;
  }

  function choose(variant: VariantName, byHand: boolean): void {
    const stage = stageAt(state.stage);
    const before = stage.before;
    if (!before) return;
    const was = state.variant;
    state.variant = variant;
    if (byHand) {
      state.auto = 0;
      dom.live.textContent = variant === "before" ? before.label : stage.after.label;
    }
    const added = variant === "after" && was === "before" ? def.model.layout(stage.after.setup).pieces.filter((p) => !def.model.layout(before.setup).pieces.includes(p)) : [];
    apply(added, false);
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  dom.range.addEventListener("input", () => go(nearest(Number(dom.range.value) / Number(dom.range.max))), { signal });
  dom.range.addEventListener("change", syncStop, { signal });
  dom.range.addEventListener(
    "keydown",
    (event) => {
      const step = STEP_KEYS[event.key];
      if (step === undefined) return;
      event.preventDefault();
      go(step === "first" ? 0 : step === "last" ? def.stages.length - 1 : state.stage + step);
    },
    { signal },
  );
  dom.stops.forEach((b) => b.addEventListener("click", () => go(Number(b.dataset.go)), { signal }));
  dom.layers.forEach((layer) =>
    layer.querySelectorAll<HTMLButtonElement>("[data-variant]").forEach((b) =>
      b.addEventListener("click", () => choose(b.dataset.variant === "before" ? "before" : "after", true), { signal }),
    ),
  );

  let last = performance.now();
  let frame = 0;
  let timer = 0;
  let sinceRead = 0;
  let sinceDescribed = 0;
  let running = false;
  let inView = true;

  function next(): void {
    if (!reducedMotion || !sim || rendered <= SETTLED) frame = requestAnimationFrame(tick);
    else timer = window.setTimeout(() => (frame = requestAnimationFrame(tick)), READ_EVERY * 1000);
  }

  function run(dt: number, raw: number): void {
    if (sim) {
      sim.advance(dt);
      sinceRead += dt;
      sinceDescribed += dt;
      warmer.work(WARM_MS.ahead);
    } else {
      handOver -= dt;
      if (!warmer.ready(state.stage, state.variant)) warmer.work(WARM_MS.waiting);
      else if (handOver <= 0) attach();
    }
    if (state.auto > 0) {
      state.auto -= dt;
      if (state.auto <= 0) {
        state.auto = 0;
        choose("after", false);
      }
    }
    if (sinceRead >= READ_EVERY) {
      sinceRead = 0;
      read();
    }
    if (sinceDescribed >= DESCRIBE_EVERY) {
      sinceDescribed = 0;
      describe();
    }
    if (!sim && rendered === 0) return;
    if (!view.ready()) return;
    view.frame(dt, raw);
    if (++rendered === SETTLED) root.classList.add("is-live");
  }

  function tick(now: number): void {
    const raw = (now - last) / 1000;
    last = now;
    try {
      run(Math.min(raw, reducedMotion ? READ_EVERY : MAX_DT), raw);
      next();
    } catch (error: unknown) {
      console.error("The systems drawing stopped after a frame failed.", error);
      running = false;
    }
  }

  function halt(): void {
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
  }

  function sync(): void {
    const want = !document.hidden && inView;
    if (want === running) return;
    running = want;
    if (want) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    } else halt();
  }

  document.addEventListener("visibilitychange", sync, { signal });
  const observer = new ResizeObserver(() => view.resize());
  observer.observe(dom.stage);
  observer.observe(dom.lede);
  const sight = new IntersectionObserver((entries) => {
    inView = entries.some((e) => e.isIntersecting);
    sync();
  });
  sight.observe(dom.stage);
  void document.fonts.ready.then(() => {
    if (!signal.aborted) view.refit();
  });

  state.stage = 0;
  state.variant = stageAt(0).before ? "before" : "after";
  view.resize();
  apply([], true);
  sync();

  return () => {
    listeners.abort();
    observer.disconnect();
    sight.disconnect();
    halt();
    view.dispose();
  };
}
