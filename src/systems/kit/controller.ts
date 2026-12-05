import { canRunScene } from "../../scene/quality";
import type { ScreenInsets } from "../../scene/types";
import { createFlatView } from "./flat";
import { formatPeople } from "./format";
import { createReadouts } from "./readouts";
import { createSim, type Sim } from "./sim";
import type { Stage, SystemDef } from "./types";
import type { View } from "./view";

const AUTO_AFTER = 6;
const WARM = 12;
const WARM_STEP = 0.25;
const READ_EVERY = 0.25;
const MAX_DT = 1 / 15;
const NARROW = 820;
const GAP = 16;

type Variant = "before" | "after";

interface Dom {
  canvas: HTMLCanvasElement;
  flat: SVGSVGElement;
  lede: HTMLElement;
  dock: HTMLElement;
  scale: HTMLElement;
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
    canvas: must<HTMLCanvasElement>(root, "[data-canvas]"),
    flat: must<SVGSVGElement>(root, "[data-flat]"),
    lede: must<HTMLElement>(root, "[data-lede]"),
    dock: must<HTMLElement>(root, "[data-dock]"),
    scale: must<HTMLElement>(root, "[data-scale]"),
    range: must<HTMLInputElement>(root, "[data-range]"),
    live: must<HTMLElement>(root, "[data-live]"),
    header: root.querySelector<HTMLElement>("[data-site]"),
    layers: [...root.querySelectorAll<HTMLElement>("[data-stage]")],
    stops: [...root.querySelectorAll<HTMLButtonElement>("[data-go]")],
    tags: new Map([...root.querySelectorAll<HTMLElement>("[data-tag]")].map((el) => [el.dataset.tag ?? "", el])),
  };
}

function measureInsets(root: HTMLElement, dom: Dom): ScreenInsets {
  const host = root.getBoundingClientRect();
  const lede = dom.lede.getBoundingClientRect();
  const dock = dom.dock.getBoundingClientRect();
  const scale = dom.scale.getBoundingClientRect();
  const header = dom.header?.getBoundingClientRect().bottom ?? 0;
  if (host.width <= NARROW) {
    return { left: GAP / 2, right: GAP / 2, top: lede.bottom - host.top + GAP / 2, bottom: host.bottom - dock.top + GAP / 2 };
  }
  return {
    left: Math.max(lede.right, dock.right) - host.left + GAP * 2,
    right: GAP * 2,
    top: header - host.top + GAP,
    bottom: host.bottom - scale.top + GAP,
  };
}

function createView<Setup>(root: HTMLElement, dom: Dom, def: SystemDef<Setup>, insets: () => ScreenInsets, build3d: (() => View) | null): View {
  if (build3d) {
    try {
      return build3d();
    } catch (error: unknown) {
      console.error("The 3D drawing could not start; showing the flat plan instead.", error);
    }
  }
  root.classList.add("no-gl");
  return createFlatView(dom.flat, dom.tags, insets);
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

export function startSystem<Setup>(root: HTMLElement, def: SystemDef<Setup>, build3d: ((host: ViewHost) => View) | null): () => void {
  const dom = readDom(root);
  const insets = (): ScreenInsets => measureInsets(root, dom);
  const view = createView(root, dom, def, insets, build3d && canRunScene() ? () => build3d({ canvas: dom.canvas, tags: dom.tags, insets }) : null);
  const readouts = createReadouts(root, def, dom.tags);
  let sim: Sim = createSim(def.model.seed, def.model.pools);

  function restart(setup: Setup, people: number): void {
    sim = createSim(def.model.seed, def.model.pools);
    sim.setSources(def.model.sources(setup, people));
    for (let t = 0; t < WARM; t += WARM_STEP) {
      sim.advance(WARM_STEP);
      if (t > WARM - 2) readouts.update(sim.snapshot());
    }
    view.attach(sim);
  }

  const state = { stage: 0, variant: "after" as Variant, auto: 0, manual: false };
  const stageAt = (i: number): Stage<Setup> => def.stages[Math.min(Math.max(i, 0), def.stages.length - 1)];
  const setupOf = (stage: Stage<Setup>, variant: Variant): Setup => (variant === "before" && stage.before ? stage.before.setup : stage.after.setup);

  const stopAt = (dom.range.dataset.stopAt ?? "").split(",").map(Number);
  const nearest = (fraction: number): number =>
    stopAt.reduce((best, at, i) => (Math.abs(at - fraction) < Math.abs((stopAt[best] ?? 0) - fraction) ? i : best), 0);

  function syncStop(): void {
    const at = stopAt[state.stage] ?? 0;
    root.style.setProperty("--stop-at", String(at));
    dom.range.value = String(Math.round(at * Number(dom.range.max)));
  }

  function apply(fresh: readonly string[]): void {
    const stage = stageAt(state.stage);
    const setup = setupOf(stage, state.variant);
    readouts.setSetup(setup, stage.people);
    restart(setup, stage.people);
    const layout = def.model.layout(setup);
    const frame = new Set([...def.model.layout(stage.after.setup).pieces, ...(stage.before ? def.model.layout(stage.before.setup).pieces : [])]);
    view.setLayout(layout, [...frame].sort(), fresh);
    view.setHot(readouts.update(sim.snapshot()));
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
    state.manual = false;
    apply([]);
    dom.live.textContent = `${stage.title}, ${formatPeople(stage.people)} people`;
  }

  function choose(variant: Variant, byHand: boolean): void {
    const stage = stageAt(state.stage);
    const before = stage.before;
    if (!before) return;
    const was = state.variant;
    state.variant = variant;
    if (byHand) {
      state.manual = true;
      state.auto = 0;
    }
    const added = variant === "after" && was === "before" ? def.model.layout(stage.after.setup).pieces.filter((p) => !def.model.layout(before.setup).pieces.includes(p)) : [];
    apply(added);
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
  let sinceRead = READ_EVERY;
  let running = false;
  let rendered = 0;

  function tick(now: number): void {
    frame = requestAnimationFrame(tick);
    const raw = (now - last) / 1000;
    last = now;
    const dt = Math.min(raw, MAX_DT);
    try {
      sim.advance(dt);
      if (state.auto > 0) {
        state.auto -= dt;
        if (state.auto <= 0) {
          state.auto = 0;
          choose("after", false);
        }
      }
      sinceRead += dt;
      if (sinceRead >= READ_EVERY) {
        sinceRead = 0;
        view.setHot(readouts.update(sim.snapshot()));
      }
      view.frame(dt, raw);
      if (++rendered === 2) root.classList.add("is-live");
    } catch (error: unknown) {
      console.error("The systems drawing stopped after a frame failed.", error);
      cancelAnimationFrame(frame);
      running = false;
    }
  }

  function sync(): void {
    const want = !document.hidden;
    if (want === running) return;
    running = want;
    if (want) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    } else cancelAnimationFrame(frame);
  }

  document.addEventListener("visibilitychange", sync, { signal });
  const observer = new ResizeObserver(() => view.resize());
  observer.observe(root);
  observer.observe(dom.lede);

  state.stage = 0;
  state.variant = stageAt(0).before ? "before" : "after";
  view.resize();
  apply([]);
  sync();

  return () => {
    listeners.abort();
    observer.disconnect();
    cancelAnimationFrame(frame);
    view.dispose();
  };
}
