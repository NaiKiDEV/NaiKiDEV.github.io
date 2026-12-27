import { Box3, BufferGeometry, Float32BufferAttribute, Line, LineSegments, Mesh, PerspectiveCamera, Points, Vector3, type Material, type Object3D } from "three";
import { rectOutline } from "../kit";
import { ACCENT, lineMaterial, type LineMaterial } from "../materials";
import { createFlows, type FlowLook } from "../flows";
import { createPiece, type PieceHandle } from "../pieces";
import { createPipeline, type Pipeline } from "../pipeline";
import { canRunScene, createQualityGovernor } from "../quality";
import type { Beat, BeatContext, SceneSpec } from "../types";
import { createWorld } from "../world";
import "./mini.css";

const FOV = 30;
const MAX_DT = 1 / 20;
const GLIDE_SECONDS = 1.2;
const PADDING = 1.2;
const MIN_DISTANCE = 3;
const MAX_DISTANCE = 60;
const GHOST = 0.6;
const FLOW_GHOST = 0.7;
const CHAPTER_RATE = 2.5;
const PULSE_SECONDS = 0.9;
const PULSE_RATE = 3;
const SWAY = 0.05;
const SWAY_PERIOD = 28;
const LABEL_DIM = 0.45;
const REFIT_PASSES = 8;
const PING_MARGIN = 0.3;
const PING_SPREAD = 0.8;
const PING_LIFT = 0.03;
const WARMUP = 3;
const LIVE_AFTER_FRAMES = 2;
const UP = new Vector3(0, 1, 0);

export interface MiniLabel {
  id: string;
  text: string;
}

export interface MiniScene {
  setStep(index: number | null): void;
  pulse(pieceId: string): void;
  dispose(): void;
}

interface Pose {
  position: Vector3;
  target: Vector3;
}

interface Glide {
  from: Pose;
  to: Pose;
  t: number;
}

interface LabelSlot {
  id: string;
  piece: PieceHandle;
  el: HTMLSpanElement;
  shown: boolean;
  opacity: number;
  x: number;
  y: number;
}

interface Ping {
  lines: LineSegments;
  material: LineMaterial;
  w: number;
  d: number;
}

interface Basis {
  dir: Vector3;
  right: Vector3;
  up: Vector3;
  tanH: number;
  tanV: number;
}

interface StepState {
  present: Set<string> | null;
  touched: Set<string> | null;
  chapterFlows: Set<string>;
}

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function freeTree(object: Object3D): void {
  object.traverse((node) => {
    if (!(node instanceof Mesh || node instanceof Line || node instanceof Points)) return;
    node.geometry.dispose();
    const materials: Material[] = Array.isArray(node.material) ? node.material : [node.material];
    for (const m of materials) m.dispose();
  });
}

function disposeObject(object: Object3D): void {
  object.removeFromParent();
  freeTree(object);
}

function fitDistance(points: readonly Vector3[], centre: Vector3, b: Basis): number {
  let distance = MIN_DISTANCE;
  for (const point of points) {
    const c = point.clone().sub(centre);
    const depth = c.dot(b.dir);
    distance = Math.max(distance, depth + Math.abs(c.dot(b.right)) / b.tanH, depth + Math.abs(c.dot(b.up)) / b.tanV);
  }
  return Math.min(distance, MAX_DISTANCE);
}

function refit(points: readonly Vector3[], target: Vector3, distance: number, b: Basis): number {
  const eye = target.clone().addScaledVector(b.dir, -distance);
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  const rel = new Vector3();
  for (const point of points) {
    rel.copy(point).sub(eye);
    const depth = Math.max(rel.dot(b.dir), 0.1);
    const x = rel.dot(b.right) / (depth * b.tanH);
    const y = rel.dot(b.up) / (depth * b.tanV);
    [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
  }
  target.addScaledVector(b.right, ((x0 + x1) / 2) * b.tanH * distance).addScaledVector(b.up, ((y0 + y1) / 2) * b.tanV * distance);
  const span = Math.max(x1 - x0, y1 - y0) / 2;
  return Math.min(Math.max(distance * span, MIN_DISTANCE), MAX_DISTANCE);
}

function fitPose(box: Box3, direction: Vector3, camera: PerspectiveCamera): Pose {
  const dir = direction.clone().normalize();
  const right = new Vector3().crossVectors(dir, UP).normalize();
  const tanV = Math.tan((camera.fov * Math.PI) / 360) / PADDING;
  const basis: Basis = { dir, right, up: new Vector3().crossVectors(right, dir).normalize(), tanH: tanV * camera.aspect, tanV };
  const points = Array.from({ length: 8 }, (_, i) => new Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
  const target = box.getCenter(new Vector3());
  let distance = fitDistance(points, target, basis);
  for (let i = 0; i < REFIT_PASSES; i++) distance = refit(points, target, distance, basis);
  return { position: target.clone().addScaledVector(dir, -distance), target };
}

function createLabelLayer(root: HTMLElement, labels: readonly MiniLabel[], pieces: ReadonlyMap<string, PieceHandle>): { layer: HTMLDivElement; slots: LabelSlot[] } {
  const layer = document.createElement("div");
  layer.className = "mini-labels";
  layer.setAttribute("aria-hidden", "true");
  const slots: LabelSlot[] = [];
  for (const label of labels) {
    const piece = pieces.get(label.id);
    if (!piece) continue;
    const el = document.createElement("span");
    el.className = "mini-label";
    el.textContent = label.text;
    el.hidden = true;
    layer.append(el);
    slots.push({ id: label.id, piece, el, shown: false, opacity: 1, x: NaN, y: NaN });
  }
  root.append(layer);
  return { layer, slots };
}

export function runMini(root: HTMLElement, canvas: HTMLCanvasElement, spec: SceneSpec, touches: readonly (readonly string[])[], labels: readonly MiniLabel[]): MiniScene {
  if (!canRunScene()) throw new Error("WebGL2 with float render targets is not available");
  const pipeline = createPipeline(canvas);
  try {
    return start(root, canvas, spec, touches, labels, pipeline);
  } catch (error: unknown) {
    pipeline.dispose();
    throw error;
  }
}

function start(root: HTMLElement, canvas: HTMLCanvasElement, spec: SceneSpec, touches: readonly (readonly string[])[], labels: readonly MiniLabel[], pipeline: Pipeline): MiniScene {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const motion = reducedMotion ? 0.35 : 1;
  const world = createWorld(spec);
  world.cursorLight.intensity = 0;
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 200);

  const pieces = new Map<string, PieceHandle>();
  for (const p of spec.pieces) {
    const handle = createPiece(p, { reducedMotion });
    world.root.add(handle.group);
    pieces.set(p.id, handle);
  }
  const flowSystem = createFlows(world.root, spec.flows);
  flowSystem.onArrive((flowId, to) => pieces.get(to)?.arrive(flowId));
  flowSystem.onDepart((flowId, from) => pieces.get(from)?.depart(flowId));
  const { layer, slots } = createLabelLayer(root, labels, pieces);

  const overviewDirection = new Vector3(...spec.overview.target).sub(new Vector3(...spec.overview.position)).normalize();
  const pieceLook = new Map<string, { focus: number; ghost: number }>();
  const flowLook = new Map<string, FlowLook>();
  const baseRate = new Map<string, number>();
  const pulses = new Map<string, number>();
  let state: StepState = { present: null, touched: null, chapterFlows: new Set() };
  let stepIndex: number | null = null;
  let snapped = false;

  function stepState(index: number | null): StepState {
    const chapter = index === null ? undefined : spec.chapters[index];
    const list = chapter?.show ?? spec.show;
    const touchedList = index === null ? [] : (touches[index] ?? []);
    return {
      present: list ? new Set(list) : null,
      touched: touchedList.length > 0 ? new Set(touchedList) : null,
      chapterFlows: new Set(chapter?.flows ?? []),
    };
  }

  const isPresent = (id: string): boolean => state.present === null || state.present.has(id);

  function applyFocus(): void {
    const { touched, chapterFlows } = state;
    for (const p of pieces.values()) {
      p.setPresence(isPresent(p.id) ? 1 : 0);
      const isTouched = touched?.has(p.id) ?? false;
      pieceLook.set(p.id, { focus: isTouched ? 1 : 0, ghost: touched && !isTouched ? GHOST : 0 });
    }
    for (const [id, f] of flowSystem.flows) {
      const ends = [f.spec.from, f.spec.to];
      const inChapter = chapterFlows.has(id);
      const inScope = touched ? inChapter || ends.every((e) => touched.has(e)) : true;
      const present = ends.every(isPresent) && (!f.spec.cued || inChapter);
      flowLook.set(id, { emphasis: inChapter ? 1 : 0, ghost: inScope ? 0 : FLOW_GHOST, presence: present ? 1 : 0 });
    }
    for (const s of slots) s.opacity = touched && !touched.has(s.id) ? LABEL_DIM : 1;
    applyLooks();
  }

  function applyLooks(): void {
    for (const p of pieces.values()) {
      const base = pieceLook.get(p.id) ?? { focus: 0, ghost: 0 };
      const pulse = pulses.get(p.id) ?? 0;
      p.setLook({ focus: Math.max(base.focus, pulse), hover: pulse, ghost: base.ghost * (1 - pulse) });
    }
    for (const [id, f] of flowSystem.flows) {
      const base = flowLook.get(id) ?? { emphasis: 0, ghost: 0, presence: 1 };
      const bump = pulses.get(f.spec.to) ?? 0;
      f.setLook({ emphasis: Math.max(base.emphasis, bump), ghost: base.ghost * (1 - bump), presence: base.presence });
      f.setRate((baseRate.get(id) ?? 1) * (1 + (PULSE_RATE - 1) * bump));
    }
  }

  let beat: Beat | null = null;
  const beatObjects: Object3D[] = [];
  const pieceOrThrow = (id: string): PieceHandle => {
    const piece = pieces.get(id);
    if (!piece) throw new Error(`scene "${spec.slug}" has no piece "${id}"`);
    return piece;
  };
  const ctx: BeatContext = {
    piece: (id) => pieceOrThrow(id).group,
    setFlowRate: (id, factor) => {
      if (flowSystem.flows.has(id)) baseRate.set(id, factor);
    },
    setTiles: (id, tiles, fade) => pieces.get(id)?.setTiles?.(tiles, fade),
    tileFrame: (id, index) => {
      const frame = pieceOrThrow(id).tileFrame?.(index);
      if (!frame) throw new Error(`piece "${id}" has no tile ${index}`);
      return frame;
    },
    dimensions: () => {
      throw new Error("dimension lines are not available in the small scene window");
    },
    add: (object) => {
      world.root.add(object);
      beatObjects.push(object);
    },
    pixelRatio: () => currentDpr,
    reducedMotion,
  };

  function endBeat(): void {
    try {
      beat?.dispose();
    } finally {
      beat = null;
      for (const o of beatObjects.splice(0)) disposeObject(o);
      baseRate.clear();
    }
  }

  function startBeat(index: number): void {
    const chapter = spec.chapters[index];
    for (const id of chapter.flows ?? []) baseRate.set(id, CHAPTER_RATE);
    const make = chapter.beat ? spec.beats?.[chapter.beat] : undefined;
    if (!make) return;
    try {
      beat = make(ctx);
    } catch (error: unknown) {
      console.error("A scene beat failed to start.", error);
      endBeat();
      spec.resetBeats?.();
    }
  }

  const base: Pose = { position: new Vector3(...spec.overview.position), target: new Vector3(...spec.overview.target) };
  let glide: Glide | null = null;
  const scratchBox = new Box3();

  function restingPose(): Pose {
    const box = new Box3();
    for (const p of pieces.values()) if (isPresent(p.id)) box.union(p.bounds(scratchBox));
    for (const f of flowSystem.flows.values()) {
      if (!state.chapterFlows.has(f.id) || flowLook.get(f.id)?.presence !== 1) continue;
      for (const point of f.spec.path) box.expandByPoint(new Vector3(...point));
    }
    if (box.isEmpty()) return { position: new Vector3(...spec.overview.position), target: new Vector3(...spec.overview.target) };
    const chapter = stepIndex === null ? undefined : spec.chapters[stepIndex];
    return fitPose(box, chapter?.view ? new Vector3(...chapter.view) : overviewDirection, camera);
  }

  function aim(snap: boolean): void {
    const to = restingPose();
    if (snap || reducedMotion) {
      glide = null;
      base.position.copy(to.position);
      base.target.copy(to.target);
      return;
    }
    glide = { from: { position: base.position.clone(), target: base.target.clone() }, to, t: 0 };
  }

  function setStep(index: number | null): void {
    if (index !== null && !spec.chapters[index]) throw new RangeError(`scene "${spec.slug}" has no chapter ${index}`);
    endBeat();
    stepIndex = index;
    state = stepState(index);
    if (index !== null) startBeat(index);
    applyFocus();
    const first = !snapped;
    snapped = true;
    if (first) {
      for (const p of pieces.values()) p.settle();
      for (const f of flowSystem.flows.values()) f.settle();
    }
    aim(first);
  }

  const pingGeometry = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(rectOutline(0, 0, 0, 1, 1), 3));
  const pings = new Map<string, Ping>();
  function pingFor(piece: PieceHandle): Ping {
    const known = pings.get(piece.id);
    if (known) return known;
    const box = piece.bounds(new Box3());
    const size = box.getSize(new Vector3());
    const centre = box.getCenter(new Vector3());
    const material = lineMaterial({ color: ACCENT, opacity: 0 });
    const lines = new LineSegments(pingGeometry, material);
    lines.position.set(centre.x, box.min.y + PING_LIFT, centre.z);
    lines.visible = false;
    world.root.add(lines);
    const ping: Ping = { lines, material, w: size.x + PING_MARGIN, d: size.z + PING_MARGIN };
    pings.set(piece.id, ping);
    return ping;
  }

  function pulse(pieceId: string): void {
    const piece = pieces.get(pieceId);
    if (disposed || !piece || !isPresent(pieceId)) return;
    pingFor(piece);
    pulses.set(pieceId, 1);
  }

  let width = 1;
  let height = 1;
  let currentDpr = 1;
  function resize(): void {
    const w = root.clientWidth;
    const h = root.clientHeight;
    if (w < 2 || h < 2) return;
    width = w;
    height = h;
    const { dpr } = pipeline.resize(width, height);
    currentDpr = dpr;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    flowSystem.setPixelScale(height * dpr * 0.62, dpr);
    if (!glide) aim(true);
    else glide.to = restingPose();
  }

  const quality = createQualityGovernor((scale) => {
    pipeline.setResolutionScale(scale);
    resize();
  });

  function moveCamera(dt: number, time: number): void {
    if (glide) {
      glide.t = Math.min(glide.t + dt / GLIDE_SECONDS, 1);
      const e = easeInOut(glide.t);
      base.position.lerpVectors(glide.from.position, glide.to.position, e);
      base.target.lerpVectors(glide.from.target, glide.to.target, e);
      if (glide.t >= 1) glide = null;
    }
    const angle = reducedMotion ? 0 : SWAY * Math.sin((time / SWAY_PERIOD) * Math.PI * 2);
    camera.position.copy(base.position).sub(base.target).applyAxisAngle(UP, angle).add(base.target);
    camera.lookAt(base.target);
  }

  function decayPulses(dt: number): void {
    for (const [id, value] of pulses) {
      const next = value - dt / PULSE_SECONDS;
      if (next <= 0) pulses.delete(id);
      else pulses.set(id, next);
    }
    for (const [id, ping] of pings) {
      const p = isPresent(id) ? (pulses.get(id) ?? 0) : 0;
      ping.lines.visible = p > 0;
      if (p <= 0) continue;
      const spread = 1 + PING_SPREAD * (1 - p);
      ping.lines.scale.set(ping.w * spread, 1, ping.d * spread);
      ping.material.uniforms.uOpacity.value = p;
    }
  }

  const projected = new Vector3();
  function placeLabels(): void {
    for (const s of slots) {
      projected.copy(s.piece.anchor).project(camera);
      const shown = isPresent(s.id) && projected.z > -1 && projected.z < 1;
      if (shown !== s.shown) {
        s.el.hidden = !shown;
        s.shown = shown;
      }
      if (!shown) continue;
      const x = Math.round((projected.x * 0.5 + 0.5) * width * 10) / 10;
      const y = Math.round((-projected.y * 0.5 + 0.5) * height * 10) / 10;
      if (x !== s.x || y !== s.y) {
        s.el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
        s.x = x;
        s.y = y;
      }
      const opacity = String(pulses.has(s.id) ? 1 : s.opacity);
      if (s.el.style.opacity !== opacity) s.el.style.opacity = opacity;
    }
  }

  let last = performance.now();
  let frame = 0;
  let running = false;
  let rendered = 0;
  let time = 0;
  let disposed = false;

  function step(now: number): void {
    const rawDt = (now - last) / 1000;
    const dt = Math.min(rawDt, MAX_DT);
    last = now;
    time += dt;
    if (time > WARMUP) quality.measure(rawDt);
    decayPulses(dt);
    applyLooks();
    moveCamera(dt, time);
    if (beat) {
      try {
        beat.update(dt * motion, time);
      } catch (error: unknown) {
        console.error("A scene beat failed and was stopped.", error);
        endBeat();
        applyLooks();
      }
    }
    for (const p of pieces.values()) p.update(dt, motion);
    flowSystem.update(dt, motion);
    pipeline.render(world.scene, camera, reducedMotion ? 0 : time);
    placeLabels();
    if (++rendered === LIVE_AFTER_FRAMES) root.dataset.miniLive = "";
  }

  function tick(now: number): void {
    frame = requestAnimationFrame(tick);
    try {
      step(now);
    } catch (error: unknown) {
      console.error("The small 3D scene stopped after a frame failed.", error);
      lose();
    }
  }

  let onScreen = false;
  const pane = root.closest<HTMLElement>("[data-window]");
  function sync(): void {
    const shown = !pane || canvas.checkVisibility({ visibilityProperty: true });
    const want = !disposed && onScreen && shown && !document.hidden;
    if (want === running) return;
    running = want;
    if (want) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    } else cancelAnimationFrame(frame);
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  document.addEventListener("visibilitychange", sync, { signal });
  const intersection = new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1]?.isIntersecting ?? onScreen;
    sync();
  });
  intersection.observe(root);
  const paneObserver = new MutationObserver(() => {
    sync();
    window.setTimeout(sync, 600);
  });
  if (pane) paneObserver.observe(pane, { attributes: true, attributeFilter: ["class", "style"] });
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(root);
  canvas.addEventListener(
    "webglcontextlost",
    (e) => {
      e.preventDefault();
      lose();
    },
    { signal },
  );

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    running = false;
    cancelAnimationFrame(frame);
    listeners.abort();
    intersection.disconnect();
    paneObserver.disconnect();
    resizeObserver.disconnect();
    try {
      endBeat();
    } finally {
      layer.remove();
      delete root.dataset.miniLive;
      freeTree(world.scene);
      pipeline.dispose();
      pipeline.renderer.forceContextLoss();
    }
  }

  function lose(): void {
    if (disposed) return;
    dispose();
    root.dispatchEvent(new CustomEvent("mini:lost"));
  }

  state = stepState(null);
  applyFocus();
  for (const p of pieces.values()) p.settle();
  for (const f of flowSystem.flows.values()) f.settle();
  resize();

  return { setStep, pulse, dispose };
}
