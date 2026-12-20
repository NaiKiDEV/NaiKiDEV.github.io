import "./visual.css";
import type { Visual, VisualHost } from "../kit/types";
import { ArchetypeStorage } from "./archetype.ts";
import { generationOf, indexOf, type Entity } from "./entity.ts";
import type { EcsPreset, Panel, StorageView as StorageMode } from "./preset.ts";
import { DT, SYSTEMS, createScene, pick } from "./scene.ts";
import type { Runner } from "./schedule.ts";
import { ScheduleView } from "./schedule-view.ts";
import type { StorageKind } from "./storage.ts";
import { StorageView, num, type Hit } from "./storage-view.ts";
import { ENTITY_LANE, type Touches } from "./trace.ts";
import { WorldView } from "./world-view.ts";

export interface EcsOptions {
  readonly modes?: boolean;
  readonly commands?: boolean;
  readonly seed?: number;
}

const KIND_LABEL: Record<StorageKind, string> = { archetype: "Archetype tables", sparse: "Sparse sets" };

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

export function createEcsVisual(options: EcsOptions = {}): Visual<EcsPreset> {
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let host: VisualHost | null = null;
  let runner: Runner = createScene("archetype", options.seed ?? 7);
  let playing = false;
  let selected: Entity | null = null;
  let lastPos: { x: number; y: number } | null = null;
  let focusSystem: string | null = null;
  let tokenSystem: string | null = null;
  const tokens = new Set<string>();
  let mode: StorageMode = "access";
  let hover: Hit | null = null;
  let hoverEntity: Entity | null = null;
  let panel: Panel = "storage";
  let raf = 0;
  let queued = 0;
  let lastTime = 0;
  let acc = 0;

  const root = el("div", "ecs");
  const bar = el("div", "ecs-bar");
  const play = button("cw-btn ecs-play", "Play");
  const stepFrame = button("cw-btn", "Step frame");
  const stepSystem = button("cw-btn", "Step system");
  const frameOut = el("span", "ecs-frame", "Frame 0");
  frameOut.setAttribute("aria-live", "off");
  bar.append(play, stepFrame, stepSystem, frameOut);

  const worldBox = el("div", "ecs-world");
  const worldCanvas = el("canvas", "ecs-world-canvas");
  worldCanvas.setAttribute("role", "img");
  worldCanvas.setAttribute("aria-label", "World");
  worldBox.append(el("span", "ecs-label", "World"), worldCanvas);

  const scheduleBox = el("div", "ecs-schedule");
  scheduleBox.id = "ecs-panel-schedule";
  scheduleBox.append(el("span", "ecs-label", "Schedule"));
  const scheduleBody = el("div", "ecs-sbody");
  scheduleBox.append(scheduleBody);

  const tabs = el("div", "ecs-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Panel");
  const storageTab = button("cw-tab", "Storage");
  const scheduleTab = button("cw-tab", "Schedule");
  for (const [t, id] of [
    [storageTab, "storage"],
    [scheduleTab, "schedule"],
  ] as const) {
    t.setAttribute("role", "tab");
    t.setAttribute("aria-controls", `ecs-panel-${id}`);
    t.dataset.panel = id;
    tabs.append(t);
  }

  const storageBox = el("div", "ecs-storage");
  storageBox.id = "ecs-panel-storage";
  const storageHead = el("div", "ecs-shead-row");
  const storageLabel = el("span", "ecs-label", "Storage");
  const kindLabel = el("span", "ecs-kind", KIND_LABEL.archetype);
  const modes = el("div", "ecs-modes");
  modes.setAttribute("role", "group");
  modes.setAttribute("aria-label", "Storage");
  const modeButtons = (["archetype", "sparse"] as const).map((k) => {
    const b = button("cw-tab", k === "archetype" ? "Archetypes" : "Sparse sets");
    b.dataset.mode = k;
    b.setAttribute("aria-pressed", String(k === "archetype"));
    modes.append(b);
    return b;
  });
  storageHead.append(storageLabel, options.modes ? modes : kindLabel);
  const scroll = el("div", "ecs-scroll");
  const storageCanvas = el("canvas", "ecs-storage-canvas");
  storageCanvas.setAttribute("role", "img");
  scroll.append(storageCanvas);
  const legend = el("div", "ecs-legend");
  legend.setAttribute("aria-hidden", "true");
  for (const [cls, text] of [
    ["read", "read"],
    ["write", "written"],
    ["visit", "visited"],
    ["lookup", "looked up"],
    ["changed", "changed"],
  ] as const) {
    const item = el("span", `ecs-key ecs-key-${cls}`, text);
    legend.append(item);
  }
  storageBox.append(storageHead, scroll, legend);

  const readout = el("div", "ecs-readout");
  const lineId = el("p", "ecs-line ecs-line-id");
  const lineValues = el("p", "ecs-line");
  const lineHover = el("p", "ecs-line ecs-line-hover");
  readout.append(lineId, lineValues, lineHover);

  root.append(bar, worldBox, scheduleBox, tabs, storageBox, readout);

  const worldView = new WorldView(worldCanvas);
  const storageView = new StorageView(storageCanvas);
  const scheduleView = new ScheduleView(scheduleBody, options.commands ?? false);

  function track(): void {
    if (selected !== null) {
      const pos = worldView.position(runner.world, selected);
      if (pos) lastPos = pos;
    }
  }

  function highlight(): { touches: Touches | null; since: number | null } {
    const system = tokenSystem ?? focusSystem;
    if (system) {
      const since = mode === "changed" ? (runner.lastRun.get(system) ?? 0) : null;
      return { touches: mode === "changed" ? null : (runner.ran.get(system)?.touches ?? null), since };
    }
    if (!playing && runner.last?.kind === "system") return { touches: runner.ran.get(runner.last.system.name)?.touches ?? null, since: null };
    return { touches: playing ? runner.frameTouches : null, since: null };
  }

  function focusTypes(): Set<number> {
    const out = new Set<number>();
    for (const t of tokens) {
      if (!t.startsWith("c:")) continue;
      const type = runner.world.types.find((x) => x.name === t.slice(2));
      if (type) out.add(type.id);
    }
    return out;
  }

  function idText(e: Entity): string {
    return `index ${indexOf(e)}, generation ${generationOf(e)}`;
  }

  function describeSelection(): void {
    const world = runner.world;
    if (selected === null) {
      lineId.textContent = "";
      lineValues.textContent = "";
      return;
    }
    if (!world.alive(selected)) {
      const now = world.entities.current(indexOf(selected));
      lineId.textContent = `Selected ${idText(selected)}: stale`;
      lineValues.textContent =
        now !== null && !world.pending.has(now) ? `Index ${indexOf(selected)} now holds generation ${generationOf(now)}` : `Index ${indexOf(selected)} is free`;
      return;
    }
    const types = world.typesOf(selected);
    let where = "";
    if (world.storage instanceof ArchetypeStorage) {
      const at = world.storage.locate(selected);
      if (at) where = `, row ${at.row} of the ${at.table.types.map((t) => t.name).join(" ")} table`;
    } else {
      where = `, in ${types.length} ${types.length === 1 ? "set" : "sets"}`;
    }
    lineId.textContent = `Selected ${idText(selected)}${where}`;
    lineValues.textContent = types.map((t) => (t.tag ? t.name : `${t.name} ${t.fields.map((f) => num(world.get(selected!, t, f))).join(" ")}`)).join("   ");
  }

  function describeHover(): void {
    const world = runner.world;
    if (hover) {
      lineHover.textContent = storageView.describe(hover);
      return;
    }
    if (hoverEntity !== null && world.alive(hoverEntity)) {
      lineHover.textContent = `${idText(hoverEntity)}: ${world
        .typesOf(hoverEntity)
        .map((t) => t.name)
        .join(" ")}`;
      return;
    }
    lineHover.textContent = "";
  }

  function render(): void {
    queued = 0;
    const world = runner.world;
    const types = focusTypes();
    const h = highlight();
    const alive = selected !== null && world.alive(selected);
    worldView.draw({
      world,
      selected: alive ? selected : null,
      ghost: selected !== null && !alive ? lastPos : null,
      visited: h.touches && (tokenSystem ?? focusSystem ?? (!playing && runner.last?.kind === "system")) ? (h.touches.cells.get(ENTITY_LANE) ?? new Map()) : null,
      focusTypes: types,
      hovered: hoverEntity,
    });
    const occupant = selected !== null && !alive ? world.entities.current(indexOf(selected)) : null;
    storageView.draw({
      world,
      touches: h.touches,
      since: h.since,
      selected: alive ? selected : null,
      occupant: occupant !== null && world.alive(occupant) ? occupant : null,
      focusTypes: types,
      idLanes: tokens.has("id"),
      hover,
    });
    lineId.classList.toggle("is-token", tokens.has("id"));
    scheduleView.update({ runner, playing, focus: tokenSystem ?? focusSystem, tokens });
    frameOut.textContent = `Frame ${runner.frame}`;
    play.textContent = playing ? "Pause" : "Play";
    play.setAttribute("aria-pressed", String(playing));
    kindLabel.textContent = KIND_LABEL[world.kind];
    for (const b of modeButtons) b.setAttribute("aria-pressed", String(b.dataset.mode === world.kind));
    root.dataset.panel = panel;
    root.dataset.view = mode;
    root.classList.toggle("is-sparse", world.kind === "sparse");
    storageTab.setAttribute("aria-selected", String(panel === "storage"));
    scheduleTab.setAttribute("aria-selected", String(panel === "schedule"));
    storageCanvas.setAttribute("aria-label", `${KIND_LABEL[world.kind]}, ${world.count} entities`);
    describeSelection();
    describeHover();
  }

  function queue(): void {
    if (!queued) queued = requestAnimationFrame(render);
  }

  function loop(now: number): void {
    if (!playing) {
      raf = 0;
      return;
    }
    acc += Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;
    let n = 0;
    while (acc >= DT && n < 3) {
      runner.stepFrame();
      track();
      acc -= DT;
      n++;
    }
    if (n) render();
    raf = requestAnimationFrame(loop);
  }

  function setPlaying(on: boolean): void {
    playing = on;
    if (on && !raf) {
      lastTime = performance.now();
      acc = DT;
      raf = requestAnimationFrame(loop);
    }
    if (!on && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    render();
  }

  function apply(preset: EcsPreset): void {
    const kind = preset.storage ?? "archetype";
    runner = createScene(kind, preset.seed ?? options.seed ?? 7);
    runner.configure(preset.systems ?? SYSTEMS.map((s) => s.name), preset.sees ?? {});
    const pickAt = Math.max(0, Math.min(preset.pickAt ?? preset.frame, preset.frame));
    runner.run(pickAt);
    selected = preset.select ? pick(runner.world, preset.select) : null;
    lastPos = null;
    track();
    for (let f = pickAt; f < preset.frame; f++) {
      runner.stepFrame();
      track();
    }
    for (let i = 0; i < (preset.step ?? 0); i++) runner.step();
    track();
    focusSystem = preset.focus ?? null;
    mode = preset.view ?? "access";
    panel = preset.panel ?? "storage";
    hover = null;
    hoverEntity = null;
    setPlaying(Boolean(preset.play) && !reduced);
    reveal();
  }

  function reveal(): void {
    const view = scroll.clientHeight;
    if (!view) return;
    if (scroll.scrollHeight <= view) {
      scroll.scrollTop = 0;
      return;
    }
    const range = storageView.focusRange(focusSystem === null);
    const pad = 6;
    if (!range) scroll.scrollTop = 0;
    else if (range.selected) scroll.scrollTop = Math.max(0, range.bottom + pad - view);
    else scroll.scrollTop = Math.max(0, Math.min(range.bottom + pad - view, range.top - pad));
  }

  play.addEventListener("click", () => setPlaying(!playing));
  stepFrame.addEventListener("click", () => {
    setPlaying(false);
    runner.stepFrame();
    track();
    render();
    host?.announce(`Frame ${runner.frame}`);
  });
  stepSystem.addEventListener("click", () => {
    setPlaying(false);
    const step = runner.step();
    track();
    render();
    if (step) host?.announce(step.kind === "system" ? `${step.system.name} ran` : "Sync point applied the commands");
  });

  worldCanvas.addEventListener("click", (event) => {
    selected = worldView.pick(runner.world, event.clientX, event.clientY);
    lastPos = null;
    track();
    if (!playing) render();
  });
  worldCanvas.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    const next = worldView.pick(runner.world, event.clientX, event.clientY);
    if (next !== hoverEntity) {
      hoverEntity = next;
      if (!playing) queue();
    }
  });
  worldCanvas.addEventListener("pointerleave", () => {
    hoverEntity = null;
    if (!playing) queue();
  });

  storageCanvas.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    hover = storageView.hit(event.clientX, event.clientY);
    if (!playing) queue();
  });
  storageCanvas.addEventListener("pointerleave", () => {
    hover = null;
    if (!playing) queue();
  });
  storageCanvas.addEventListener("click", (event) => {
    const hit = storageView.hit(event.clientX, event.clientY);
    const e = hit ? storageView.entityAt(hit) : null;
    if (e === null) return;
    selected = e;
    lastPos = null;
    track();
    if (!playing) render();
  });

  scheduleView.onPick = (name) => {
    focusSystem = focusSystem === name ? null : name;
    render();
  };

  for (const t of [storageTab, scheduleTab]) {
    t.addEventListener("click", () => {
      panel = t.dataset.panel === "schedule" ? "schedule" : "storage";
      render();
    });
  }

  for (const b of modeButtons) {
    b.addEventListener("click", () => {
      const kind = b.dataset.mode === "sparse" ? "sparse" : "archetype";
      if (kind === runner.world.kind) return;
      runner.swapWorld(runner.world.convert(kind));
      hover = null;
      render();
    });
  }

  return {
    mount(h) {
      host = h;
      h.root.append(root);
      const resize = (): void => {
        worldView.resize();
        render();
      };
      new ResizeObserver(resize).observe(root);
      void document.fonts?.ready.then(render);
      runner.run(90);
      resize();
    },
    apply,
    focus(ids, on) {
      for (const id of ids) {
        if (on) tokens.add(id);
        else tokens.delete(id);
      }
      tokenSystem = null;
      for (const t of tokens) if (t.startsWith("s:")) tokenSystem = t.slice(2);
      render();
    },
  };
}
