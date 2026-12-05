import { Box3, BufferGeometry, Float32BufferAttribute, LineSegments, PerspectiveCamera, Scene, Vector3 } from "three";
import { rectOutline } from "../../scene/kit";
import { lineMaterial, type LineMaterial } from "../../scene/materials";
import { createPiece, type PieceHandle } from "../../scene/pieces";
import { createPipeline } from "../../scene/pipeline";
import { createQualityGovernor } from "../../scene/quality";
import type { SceneSpec, ScreenInsets } from "../../scene/types";
import { createWorld } from "../../scene/world";
import { applyInsets, fitBox, type Pose } from "./camera";
import { PAINT } from "./palette";
import type { Pool, Sim } from "./sim";
import { createTokens, type PileDot } from "./tokens";
import type { Drawing, Layout, PoolDef } from "./types";
import { createWires, wireKey } from "./wires";
import type { View } from "./view";

const GLIDE = 1.3;
const SWAY = 0.035;
const SWAY_PERIOD = 30;
const RING_MARGIN = 0.32;
const RING_RATE = 1.3;
const PILE_STEP = 0.26;
const PILE_ROWS = 4;
const PILE_SIDE_MAX = 40;
const PILE_TOP_ROWS = 2;
const PILE_TOP_MAX = 26;
const FOCUS_SECONDS = 2.4;
const WARMUP = 3;
const PORTRAIT = 1.3;
const EDGE_ROOM = 8;
const MEASURE_EVERY = 20;
const UP = new Vector3(0, 1, 0);

interface Ring {
  material: LineMaterial;
  lines: LineSegments;
  level: number;
  hot: boolean;
}

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function createView3d(
  canvas: HTMLCanvasElement,
  host: HTMLElement,
  drawing: Drawing,
  pools: readonly PoolDef[],
  tags: ReadonlyMap<string, HTMLElement>,
  insets: () => ScreenInsets,
  reducedMotion: boolean,
): View {
  const pipeline = createPipeline(canvas);
  const spec: SceneSpec = {
    slug: "system",
    overview: { position: [0, 20, 20], target: [0, 0, 0] },
    chambers: [],
    pieces: [],
    flows: [],
    chapters: [],
    lamp: drawing.lamp,
  };
  const world = createWorld(spec);
  world.cursorLight.intensity = 0;
  const camera = new PerspectiveCamera(30, 1, 0.1, 300);
  const overlay = new Scene();

  const specs = new Map(drawing.pieces.map((p) => [p.id, p]));
  const pieces = new Map<string, PieceHandle>();
  for (const p of drawing.pieces) {
    const handle = createPiece(p, { reducedMotion });
    world.root.add(handle.group);
    handle.setPresence(0);
    handle.settle();
    pieces.set(p.id, handle);
  }
  const wires = createWires(world.root, specs, drawing.wires);

  const box = new Box3();
  const tops = new Map<string, Vector3>();
  const footprints = new Map<string, Box3>();
  for (const [id, handle] of pieces) {
    handle.bounds(box);
    footprints.set(id, box.clone());
    tops.set(id, new Vector3((box.min.x + box.max.x) / 2, box.max.y + 0.1, (box.min.z + box.max.z) / 2));
  }
  const tokens = createTokens(overlay, wires, (id) => tops.get(id) ?? null);
  let sim: Sim | null = null;

  const rings = new Map<string, Ring>();
  for (const [id, b] of footprints) {
    const w = b.max.x - b.min.x + RING_MARGIN * 2;
    const d = b.max.z - b.min.z + RING_MARGIN * 2;
    const geometry = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(rectOutline((b.min.x + b.max.x) / 2, 0.02, (b.min.z + b.max.z) / 2, w, d), 3));
    const material = lineMaterial({ color: PAINT.hot, opacity: 0, dash: 0.16 });
    material.depthTest = false;
    const lines = new LineSegments(geometry, material);
    lines.computeLineDistances();
    lines.visible = false;
    overlay.add(lines);
    rings.set(id, { material, lines, level: 0, hot: false });
  }

  const present = new Set<string>();
  const focusUntil = new Map<string, number>();
  let framed: readonly string[] = [];
  const direction = new Vector3(...drawing.view).normalize();
  const portraitDirection = new Vector3(...drawing.portraitView).normalize();
  const base: Pose = { position: new Vector3(0, 20, 20), target: new Vector3() };
  let glide: { from: Pose; to: Pose; t: number } | null = null;
  let time = 0;
  let width = 1;
  let height = 1;
  let first = true;

  function restingPose(): Pose {
    const frame = new Box3();
    for (const id of framed) {
      const f = footprints.get(id);
      if (f) frame.union(f);
    }
    if (frame.isEmpty()) return { position: base.position.clone(), target: base.target.clone() };
    const box = insets();
    const free = applyInsets(camera, width, height, box);
    const portrait = width - box.left - box.right < (height - box.top - box.bottom) * PORTRAIT;
    return fitBox(camera, frame, portrait ? portraitDirection : direction, free);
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

  const pilePositions = (p: Pool, def: PoolDef, out: PileDot[]): void => {
    const b = footprints.get(def.piece);
    if (!b || !present.has(def.piece) || p.queue.length === 0) return;
    const cz = (b.min.z + b.max.z) / 2;
    if (def.pile === "top") {
      const perRow = Math.floor(PILE_TOP_MAX / PILE_TOP_ROWS);
      const stepX = (b.max.x - b.min.x - 0.2) / perRow;
      p.queue.slice(0, PILE_TOP_MAX).forEach((r, i) => {
        const row = i % PILE_TOP_ROWS;
        const col = Math.floor(i / PILE_TOP_ROWS);
        out.push({ x: b.min.x + 0.1 + stepX * (col + 0.5), y: b.max.y + 0.06, z: cz + (row - 0.5) * 0.26, paint: r.paint });
      });
      return;
    }
    p.queue.slice(0, PILE_SIDE_MAX).forEach((r, i) => {
      const row = i % PILE_ROWS;
      const col = Math.floor(i / PILE_ROWS);
      out.push({ x: b.min.x - 0.28 - col * PILE_STEP, y: 0.12, z: cz + (row - (PILE_ROWS - 1) / 2) * PILE_STEP, paint: r.paint });
    });
  };

  function piles(): PileDot[] {
    const out: PileDot[] = [];
    for (const def of pools) {
      if (!def.pile) continue;
      const p = sim?.pools.get(def.id);
      if (p) pilePositions(p, def, out);
    }
    return out;
  }

  function lightLamps(): void {
    for (const def of pools) {
      if (!def.lamps || !present.has(def.piece)) continue;
      const p = sim?.pools.get(def.id);
      if (!p) continue;
      const lamps = drawing.lamps.get(def.piece);
      const lit = Math.round((Math.min(p.busy, p.size) / Math.max(p.size, 1)) * lamps.length);
      for (let i = 0; i < lit; i++) lamps[i].pulse(1);
    }
  }

  function updateRings(dt: number): void {
    const k = 1 - Math.exp(-dt * 6);
    for (const [id, ring] of rings) {
      const target = ring.hot && present.has(id) ? 1 : 0;
      ring.level += (target - ring.level) * k;
      if (ring.level < 0.01 && target === 0) ring.level = 0;
      ring.lines.visible = ring.level > 0;
      const beat = reducedMotion ? 1 : 0.65 + 0.35 * Math.sin(time * Math.PI * 2 * RING_RATE);
      ring.material.uniforms.uOpacity.value = ring.level * beat;
    }
  }

  function updateFocus(): void {
    for (const [id, handle] of pieces) {
      const until = focusUntil.get(id) ?? 0;
      handle.setLook({ focus: 0, hover: until > time ? 0.85 : 0, ghost: 0 });
    }
  }

  function moveCamera(dt: number): void {
    if (glide) {
      glide.t = Math.min(glide.t + dt / GLIDE, 1);
      const e = easeInOut(glide.t);
      base.position.lerpVectors(glide.from.position, glide.to.position, e);
      base.target.lerpVectors(glide.from.target, glide.to.target, e);
      if (glide.t >= 1) glide = null;
    }
    const angle = reducedMotion ? 0 : SWAY * Math.sin((time / SWAY_PERIOD) * Math.PI * 2);
    camera.position.copy(base.position).sub(base.target).applyAxisAngle(UP, angle).add(base.target);
    camera.lookAt(base.target);
  }

  const projected = new Vector3();
  const tagState = new Map<string, { x: number; y: number; shown: boolean }>();
  const tagWidth = new Map<string, number>();
  let measured = 0;
  function placeTags(): void {
    if (measured-- <= 0) {
      measured = MEASURE_EVERY;
      for (const [id, el] of tags) tagWidth.set(id, el.firstElementChild instanceof HTMLElement ? el.firstElementChild.offsetWidth : 0);
    }
    for (const [id, el] of tags) {
      const handle = pieces.get(id);
      if (!handle) continue;
      projected.copy(handle.anchor).project(camera);
      const shown = present.has(id) && projected.z > -1 && projected.z < 1;
      const last = tagState.get(id) ?? { x: NaN, y: NaN, shown: !shown };
      if (shown !== last.shown) el.classList.toggle("is-shown", shown);
      const half = (tagWidth.get(id) ?? 0) / 2 + EDGE_ROOM;
      const x = Math.round(Math.min(Math.max((projected.x * 0.5 + 0.5) * width, half), width - half));
      const y = Math.round((-projected.y * 0.5 + 0.5) * height);
      if (shown && (x !== last.x || y !== last.y)) el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      tagState.set(id, { x, y, shown });
    }
  }

  let dpr = 1;
  function resize(): void {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (w < 2 || h < 2) return;
    width = w;
    height = h;
    dpr = pipeline.resize(width, height).dpr;
    tokens.setPixelScale(height * dpr * 0.62, dpr);
    if (glide) glide.to = restingPose();
    else aim(true);
  }

  const quality = createQualityGovernor((scale) => {
    pipeline.setResolutionScale(scale);
    resize();
  });

  return {
    setLayout(layout: Layout, frame: readonly string[], fresh: readonly string[]) {
      present.clear();
      for (const id of layout.pieces) present.add(id);
      for (const [id, handle] of pieces) handle.setPresence(present.has(id) ? 1 : 0);
      wires.setPresent(new Set(layout.wires.map(([a, b]) => wireKey(a, b))));
      for (const id of fresh) focusUntil.set(id, time + FOCUS_SECONDS);
      const reframe = frame.join() !== framed.join();
      framed = frame;
      if (first) {
        for (const handle of pieces.values()) handle.settle();
        wires.settle();
      }
      if (reframe || first) aim(first);
      first = false;
    },
    attach(next) {
      sim = next;
      tokens.clear();
      next.watch(tokens.watcher);
    },
    setHot(ids) {
      for (const [id, ring] of rings) ring.hot = ids.has(id);
    },
    frame(dt, rawDt) {
      time += dt;
      if (time > WARMUP) quality.measure(rawDt);
      moveCamera(dt);
      updateFocus();
      lightLamps();
      const motion = reducedMotion ? 0.35 : 1;
      for (const handle of pieces.values()) handle.update(dt, motion);
      wires.update(dt);
      updateRings(dt);
      tokens.update(dt, !reducedMotion, piles());
      pipeline.render(world.scene, camera, reducedMotion ? 0 : time);
      pipeline.renderer.render(overlay, camera);
      placeTags();
    },
    resize,
    dispose() {
      tokens.clear();
      world.scene.traverse((node) => {
        if ("geometry" in node && node.geometry instanceof BufferGeometry) node.geometry.dispose();
      });
      pipeline.dispose();
      pipeline.renderer.forceContextLoss();
    },
  };
}
