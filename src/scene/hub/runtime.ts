import { Box3, Group, Plane, Raycaster, Vector2, Vector3, type Object3D } from "three";
import { reveal, takeArrival } from "../arrival";
import { createDirector } from "../director";
import { createFlows } from "../flows";
import { createPiece, type PieceHandle } from "../pieces";
import { createLamp, subjectOf, type Subject } from "../lamp";
import { createPipeline } from "../pipeline";
import { createQualityGovernor } from "../quality";
import type { ScreenInsets } from "../types";
import { createWorld } from "../world";
import type { HomeScene } from "../../scenes/home";
import { NOTE_KINDS, type Destination } from "../../scenes/home/types";
import { createEntry } from "./entry";
import { readHash, sameDocumentHash, writeHash, type Drawer } from "./drawer";
import type { HubUi } from "./ui";

const CLICK_SLOP = 6;
const MAX_DT = 1 / 20;
const LIVE_AFTER_FRAMES = 2;
const OVERVIEW_FILL = 1.15;
const PORTRAIT_FILL = 1;
const SWING = 0.55;
const HOT_RATE = 3;
const GHOST = 0.2;
const CURSOR_HEIGHT = 0.8;
const INSET_RATE = 9;
const ROOMY = 1280;
const DOT_SCALE = 0.76;
const FOCUS = 0.5;
const LAMP_RATE = 6;
const RETURN_SECONDS = 1.25;
const CLOSE_POWER = 6.4;
const CLARITY = 0.4;
const CLARITY_RATE = 5;

export function runHub(root: HTMLElement, canvas: HTMLCanvasElement, home: HomeScene, destinations: readonly Destination[], ui: HubUi, drawer: Drawer): () => void {
  const { spec } = home;
  const listeners = new AbortController();
  const { signal } = listeners;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pipeline = createPipeline(canvas, { dotScale: DOT_SCALE });
  const world = createWorld(spec);
  const content = new Group();
  content.scale.setScalar(home.scale);
  world.root.add(content);
  const director = createDirector(canvas, spec.overview, reducedMotion);
  director.controls.enablePan = false;
  const byId = new Map(destinations.map((d) => [d.id, d]));
  const isNote = (id: string): boolean => NOTE_KINDS.includes(byId.get(id)?.kind ?? "project");

  const pieces = new Map<string, PieceHandle>();
  for (const p of spec.pieces) {
    const handle = createPiece(p, { reducedMotion, seatLamps: true });
    content.add(handle.group);
    pieces.set(p.id, handle);
  }
  const flowSystem = createFlows(content, spec.flows);
  flowSystem.onArrive((flowId, to) => pieces.get(to)?.arrive(flowId));
  flowSystem.onDepart((flowId, from) => pieces.get(from)?.depart(flowId));
  const pickables = [...pieces.values()].flatMap((p) => p.pickables);
  const entry = createEntry({
    director,
    pieces,
    reducedMotion,
    signal: listeners.signal,
    onLeave() {
      root.classList.add("is-leaving");
      apply();
    },
    onReturn() {
      root.classList.add("has-arrived");
      root.classList.remove("is-leaving");
      last = performance.now();
      state.hover = null;
      state.labelHover = null;
      state.picked = null;
      overview(RETURN_SECONDS);
      apply();
    },
    onSettled: () => apply(),
  });
  const veils = pickables.filter((m) => m.userData.veil === true).map((m) => ({ id: m.userData.piece as string, now: 0, veil: pipeline.addVeil(m) }));
  const anchors = new Map([...pieces.values()].map((p) => [p.id, p.anchor]));

  const allBounds = new Box3();
  const scratch = new Box3();
  const subjects = new Map<string, Subject | null>();
  for (const p of pieces.values()) {
    p.bounds(scratch);
    allBounds.union(scratch);
    subjects.set(p.id, subjectOf(scratch));
  }
  const lamp = createLamp(world.lamp, CLOSE_POWER, reducedMotion);
  const overviewDirection = new Vector3(...spec.overview.target).sub(new Vector3(...spec.overview.position)).normalize();

  const state = { hover: null as string | null, labelHover: null as string | null, current: null as string | null, picked: null as string | null };
  const hot = (): string | null => state.labelHover ?? state.hover;
  const lit = (): string | null => hot() ?? drawer.current() ?? (entry.returning() ? null : state.current);
  const watched = (): string | null => entry.active() ?? hot() ?? drawer.current() ?? state.picked;
  const labelFor = (id: string | null): HTMLAnchorElement | undefined => ui.labels.find((l) => l.dataset.dest === id);

  function apply(): void {
    const opening = entry.active();
    if (opening !== null) {
      for (const p of pieces.values()) p.setLook({ hover: 0, focus: 0, ghost: p.id === opening ? 0 : 1 });
      for (const f of flowSystem.flows.values()) f.setLook({ emphasis: 0, ghost: f.spec.to === opening ? 0 : 1 });
      return;
    }
    const active = hot();
    const note = drawer.current();
    const on = lit();
    for (const p of pieces.values()) {
      const isOn = p.id === on;
      p.setLook({ hover: isOn ? 1 : 0, focus: isOn && (active !== null || p.id === note) ? FOCUS : 0, ghost: active !== null && !isOn ? GHOST : 0 });
    }
    for (const f of flowSystem.flows.values()) {
      const isOn = f.spec.to === on;
      f.setLook({ emphasis: isOn ? 1 : 0, ghost: active !== null && !isOn ? 1 : 0 });
      f.setRate(isOn ? HOT_RATE : 1);
    }
    if (active !== null) {
      state.current = active;
      state.picked = null;
    }
    const destination = active === null ? undefined : byId.get(active);
    if (destination?.kind === "project") entry.warm(destination.id, destination.href);
    ui.showLayer(state.current !== null && !isNote(state.current) ? state.current : null);
  }

  function select(id: string | null): void {
    state.current = id;
    state.picked = id;
    apply();
  }

  function openDrawer(id: string): void {
    if (entry.active() !== null || !drawer.open(id)) return;
    state.current = id;
    writeHash(id);
    apply();
  }

  function afterClose(): void {
    writeHash(null);
    apply();
  }

  function closeDrawer(): void {
    if (drawer.close()) afterClose();
  }
  drawer.onClose(afterClose);

  function activate(id: string, newTab: boolean): void {
    const destination = byId.get(id);
    if (!destination || entry.active() !== null) return;
    if (isNote(id)) openDrawer(id);
    else if (newTab) window.open(destination.href, "_blank", "noopener");
    else if (destination.kind === "project") entry.open(id, destination.href);
    else window.location.assign(destination.href);
  }

  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const boardPlane = new Plane(new Vector3(0, 1, 0), 0);
  const cursor = new Vector3();
  const cursorTarget = new Vector3();
  let pointerIn = false;
  let pendingPick = false;
  let dragging = false;
  let lampOn: string | null = null;
  let down: { x: number; y: number; touch: boolean } | null = null;
  const lastPointer = { x: 0, y: 0 };

  function isShown(object: Object3D): boolean {
    for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
    return true;
  }

  function pickAt(x: number, y: number): string | null {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, director.camera);
    if (raycaster.ray.intersectPlane(boardPlane, cursorTarget)) cursorTarget.y = CURSOR_HEIGHT;
    const hit = raycaster.intersectObjects(pickables, false).find((h) => isShown(h.object));
    return (hit?.object.userData.piece as string | undefined) ?? null;
  }

  canvas.addEventListener(
    "pointermove",
    (e) => {
      lastPointer.x = e.clientX;
      lastPointer.y = e.clientY;
      pointerIn = e.pointerType === "mouse";
      pendingPick = true;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_SLOP) {
        down = null;
        dragging = true;
      }
    },
    { signal },
  );
  canvas.addEventListener(
    "pointerleave",
    () => {
      pointerIn = false;
      if (state.hover === null) return;
      state.hover = null;
      apply();
    },
    { signal },
  );
  for (const type of ["pointerup", "pointercancel"] as const) window.addEventListener(type, () => (dragging = false), { signal });
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      down = e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY, touch: e.pointerType !== "mouse" } : null;
    },
    { signal },
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (!down || !e.isPrimary || e.button !== 0) return;
      const touch = down.touch;
      down = null;
      const id = pickAt(e.clientX, e.clientY);
      if (!id) {
        closeDrawer();
        if (touch) select(null);
        return;
      }
      if (touch && !isNote(id) && state.current !== id) select(id);
      else activate(id, e.ctrlKey || e.metaKey);
    },
    { signal },
  );

  for (const el of ui.labels) {
    const id = el.dataset.dest ?? "";
    el.addEventListener(
      "pointerenter",
      (e) => {
        if (e.pointerType !== "mouse") return;
        state.labelHover = id;
        apply();
      },
      { signal },
    );
    el.addEventListener(
      "pointerleave",
      () => {
        if (state.labelHover !== id) return;
        state.labelHover = null;
        apply();
      },
      { signal },
    );
    el.addEventListener(
      "focus",
      () => {
        if (el.matches(":focus-visible") && !isNote(id)) select(id);
      },
      { signal },
    );
    el.addEventListener(
      "click",
      (e) => {
        const pointer = e instanceof PointerEvent ? e.pointerType : "";
        if (isNote(id)) {
          e.preventDefault();
          openDrawer(id);
          return;
        }
        if ((pointer === "touch" || pointer === "pen") && state.current !== id) {
          e.preventDefault();
          select(id);
          return;
        }
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || byId.get(id)?.kind !== "project") return;
        e.preventDefault();
        activate(id, false);
      },
      { signal },
    );
  }

  const fromHash = (): void => {
    const id = readHash();
    if (id && isNote(id)) openDrawer(id);
    else if (drawer.current() !== null) closeDrawer();
  };
  window.addEventListener("hashchange", fromHash, { signal });
  root.addEventListener(
    "click",
    (e) => {
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.dataset.dest) return;
      const id = sameDocumentHash(link);
      if (!id || !isNote(id)) return;
      e.preventDefault();
      openDrawer(id);
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape") return;
      if (entry.active() !== null) {
        entry.cancel();
        return;
      }
      if (drawer.current() !== null) {
        closeDrawer();
        return;
      }
      if (state.current === null) return;
      if (document.activeElement?.closest("[data-slot]")) labelFor(state.current)?.focus({ preventScroll: true });
      select(null);
    },
    { signal },
  );

  let width = 1;
  let height = 1;
  let framed = false;
  let landing = reducedMotion ? null : takeArrival();
  let drawerInset = drawer.inset();
  let fullInset = drawerInset;
  const insets = (): ScreenInsets => {
    const base = ui.insets();
    const open = fullInset > 0 ? drawerInset / fullInset : 0;
    const left = width < ROOMY ? base.left * (1 - open) : base.left;
    return { ...base, left, right: base.right + drawerInset };
  };
  function overview(seconds?: number): void {
    director.frame(allBounds, overviewDirection, width < height ? PORTRAIT_FILL : OVERVIEW_FILL, true, seconds);
  }
  function resize(): void {
    width = canvas.clientWidth || window.innerWidth;
    height = canvas.clientHeight || window.innerHeight;
    drawerInset = drawer.inset();
    if (drawerInset > 0) fullInset = drawerInset;
    const { dpr } = pipeline.resize(width, height);
    director.resize(width, height, insets());
    flowSystem.setPixelScale(height * dpr * 0.62, dpr);
    if (!framed) {
      framed = true;
      overview();
      const azimuth = Math.atan2(-overviewDirection.x, -overviewDirection.z);
      director.controls.minAzimuthAngle = azimuth - SWING;
      director.controls.maxAzimuthAngle = azimuth + SWING;
    }
    if (landing && !entry.land(landing)) landing = null;
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  resize();
  void document.fonts?.ready.then(() => {
    if (!signal.aborted) resize();
  });

  const quality = createQualityGovernor((scale) => {
    pipeline.setResolutionScale(scale);
    resize();
  });

  let last = performance.now();
  let frame = 0;
  let rendered = 0;
  let time = 0;
  const motion = reducedMotion ? 0.35 : 1;

  function tick(now: number): void {
    frame = requestAnimationFrame(tick);
    try {
      step(now);
    } catch (error: unknown) {
      console.error("The 3D scene stopped after a frame failed.", error);
      stop();
      root.dispatchEvent(new CustomEvent("scene:lost"));
    }
  }

  function followDrawer(dt: number): void {
    const target = drawer.inset();
    if (target > 0) fullInset = target;
    if (target === drawerInset) return;
    const next = reducedMotion ? target : drawerInset + (target - drawerInset) * (1 - Math.exp(-dt * INSET_RATE));
    drawerInset = Math.abs(target - next) < 0.5 ? target : next;
    director.resize(width, height, insets());
  }

  function step(now: number): void {
    const rawDt = (now - last) / 1000;
    const dt = Math.min(rawDt, MAX_DT);
    last = now;
    time += dt;
    if (time > 3) quality.measure(rawDt);

    entry.update();
    if (entry.active() === null && (pendingPick || pointerIn)) {
      pendingPick = false;
      const id = pointerIn ? pickAt(lastPointer.x, lastPointer.y) : null;
      canvas.style.cursor = id ? "pointer" : "";
      if (id !== state.hover) {
        state.hover = id;
        apply();
      }
    }
    const leaving = entry.active() !== null;
    cursor.lerp(cursorTarget, 1 - Math.exp(-dt * 8));
    world.cursorLight.position.copy(cursor);
    world.cursorLight.intensity += ((pointerIn && !leaving ? 7 : 0) - world.cursorLight.intensity) * (1 - Math.exp(-dt * (leaving ? LAMP_RATE : 4)));
    if (!dragging) lampOn = watched();
    const subject = subjects.get(lampOn ?? "") ?? null;
    if (leaving && subject) lamp.handOver(dt, subject);
    else lamp.update(dt, subject);

    followDrawer(dt);
    director.setIdle(entry.active() === null && hot() === null && drawer.current() === null && !reducedMotion);
    director.update(dt);
    for (const p of pieces.values()) p.update(dt, motion);
    flowSystem.update(dt, motion);
    for (const v of veils) {
      v.now += ((v.id === lit() ? CLARITY : 0) - v.now) * (1 - Math.exp(-dt * CLARITY_RATE));
      v.veil.setClarity(v.now);
    }
    pipeline.render(world.scene, director.camera, reducedMotion ? 0 : time);
    if (++rendered === LIVE_AFTER_FRAMES) goLive();
    ui.place(director.camera, width, height, anchors, lit(), drawer.cover());
  }

  function goLive(): void {
    root.classList.toggle("has-arrived", landing !== null);
    root.classList.add("is-live");
    reveal();
    if (!landing) return;
    state.current = landing.slug;
    landing = null;
    entry.comeBack();
  }

  apply();
  if (landing) {
    const subject = subjects.get(landing.slug);
    if (subject) lamp.snap(subject);
    for (const p of pieces.values()) p.settle();
  }
  fromHash();
  frame = requestAnimationFrame(tick);

  function stop(): void {
    cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    listeners.abort();
    director.controls.dispose();
    pipeline.dispose();
    ui.dispose();
  }
  canvas.addEventListener(
    "webglcontextlost",
    (e) => {
      e.preventDefault();
      stop();
      root.dispatchEvent(new CustomEvent("scene:lost"));
    },
    { signal },
  );
  return stop;
}
