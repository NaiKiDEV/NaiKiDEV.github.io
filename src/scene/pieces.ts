
import {
  BoxGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Path,
  Shape,
  SphereGeometry,
  Vector3,
  type Box3,
  type BufferGeometry,
  type Mesh,
  type Object3D,
} from "three";
import { createAssembly, paneTiles, rectOutline, ring, TILE_DEPTH, type PieceLook } from "./kit";
import type { ClusterPart, CustomBuild, Kit, PieceSpec, Rect, Vec3 } from "./types";

export type { PieceLook } from "./kit";

const EASE = 7;
const PRESENCE_EASE = 5;
const ARRIVAL_DROP = 0.7;
const EXTERNAL_DASH = 0.18;

export interface PieceHandle {
  id: string;
  group: Group;
  anchor: Vector3;
  pickables: Mesh[];
  setLook(target: Partial<PieceLook>): void;
  setPresence(target: number): void;
  settle(): void;
  update(dt: number, motion: number): void;
  arrive(flowId: string): void;
  depart(flowId: string): void;
  bounds(target: Box3, within?: Object3D): Box3;
  setTiles?(tiles: readonly Rect[], fade?: readonly number[]): void;
  tileFrame?(index: number): { center: [number, number, number]; w: number; h: number };
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

export function createPiece(spec: PieceSpec, options: { reducedMotion?: boolean; seatLamps?: boolean } = {}): PieceHandle {
  const group = new Group();
  group.position.set(...spec.position);
  group.scale.setScalar(spec.scale ?? 1);
  group.name = spec.id;
  const assembly = createAssembly(spec.id, group, {
    dash: spec.external ? EXTERNAL_DASH : 0,
    reducedMotion: options.reducedMotion ?? prefersReducedMotion(),
    tint: spec.tint,
    seatLamps: options.seatLamps,
  });
  const built = buildShape(spec, assembly.kit);
  assembly.finish();

  const anchorLocal = new Vector3(...(spec.labelAt ?? [0, built.top + 0.35, 0]));
  const anchor = new Vector3();
  const look: PieceLook = { focus: 0, ghost: 0, hover: 0, xray: 0 };
  const target: PieceLook = { ...look };
  const tiles = built.tiles;
  const baseY = group.position.y;
  const presence = { now: 1, target: 1 };
  const shownLook: PieceLook = { ...look };

  function bounds(box: Box3, within?: Object3D): Box3 {
    if (presence.now >= 1) return assembly.bounds(box, within);
    const { visible } = group;
    group.visible = true;
    group.position.y = baseY;
    assembly.bounds(box, within);
    group.visible = visible;
    group.position.y = baseY + (1 - presence.now) * ARRIVAL_DROP;
    return box;
  }

  return {
    id: spec.id,
    group,
    anchor,
    pickables: assembly.pickables,
    setLook(next) {
      Object.assign(target, next);
    },
    setPresence(next) {
      presence.target = next;
    },
    settle() {
      presence.now = presence.target;
      group.visible = presence.now > 0.01;
      group.position.y = baseY + (1 - presence.now) * ARRIVAL_DROP;
    },
    update(dt, motion) {
      const k = 1 - Math.exp(-dt * EASE);
      look.focus += (target.focus - look.focus) * k;
      look.ghost += (target.ghost - look.ghost) * k;
      look.hover += (target.hover - look.hover) * k;
      look.xray += (target.xray - look.xray) * k;
      if (presence.now !== presence.target) {
        presence.now += (presence.target - presence.now) * (1 - Math.exp(-dt * PRESENCE_EASE * Math.max(motion, 0.5)));
        if (Math.abs(presence.target - presence.now) < 1e-3) presence.now = presence.target;
        group.visible = presence.now > 0.01;
        group.position.y = baseY + (1 - presence.now) * ARRIVAL_DROP;
      }
      Object.assign(shownLook, look);
      shownLook.ghost = Math.max(look.ghost, 1 - presence.now);
      assembly.applyLook(shownLook);
      assembly.tick(dt * motion);
      group.updateWorldMatrix(true, false);
      anchor.copy(anchorLocal).applyMatrix4(group.matrixWorld);
    },
    arrive: assembly.arrive,
    depart: assembly.depart,
    bounds,
    ...(tiles && {
      setTiles: (next: readonly Rect[], fade?: readonly number[]) => tiles.set(next, fade),
      tileFrame: (index: number) => tiles.frame(index),
    }),
  };
}

function buildShape(spec: PieceSpec, kit: Kit): CustomBuild {
  const shape = spec.shape;
  switch (shape.kind) {
    case "custom":
      return shape.build(kit);
    case "block":
      return block(kit, shape.size);
    case "drum":
      return drum(kit, shape.radius, shape.height, spec);
    case "membrane":
      return membrane(kit, shape.size, shape.ports);
    case "window":
      return windowShape(kit, shape.size, shape.tiles);
    case "screen":
      return screen(kit, shape.size);
    case "dome":
      return dome(kit, shape.radius);
    case "cluster":
      return cluster(kit, shape.parts);
  }
}


function block(kit: Kit, size: Vec3): CustomBuild {
  const [w, h, d] = size;
  kit.box(size);
  kit.lines(rectOutline(0, h + 0.002, 0, w * 0.78, d * 0.78));
  return { top: h };
}

function drum(kit: Kit, r: number, h: number, spec: PieceSpec): CustomBuild {
  kit.cylinder(r, h, { segments: 56 });
  if (!spec.plain) {
    kit.lines(ring(r * 0.72, h + 0.002, 48));
    const staves: number[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      staves.push(Math.cos(a) * r, 0, Math.sin(a) * r, Math.cos(a) * r, h, Math.sin(a) * r);
    }
    kit.lines(staves, { opacity: 0.14 });
  }
  return { top: h };
}

function membraneGeometry(size: Vec3, ports: readonly Vec3[]): BufferGeometry {
  const [t, h, d] = size;
  const shape = new Shape();
  shape.moveTo(-d / 2, 0);
  shape.lineTo(d / 2, 0);
  shape.lineTo(d / 2, h);
  shape.lineTo(-d / 2, h);
  shape.lineTo(-d / 2, 0);
  for (const [, py, pz] of ports) {
    const hole = new Path();
    const [w, ph] = [0.62, 0.36];
    hole.moveTo(pz - w / 2, py - ph / 2);
    hole.lineTo(pz - w / 2, py + ph / 2);
    hole.lineTo(pz + w / 2, py + ph / 2);
    hole.lineTo(pz + w / 2, py - ph / 2);
    hole.lineTo(pz - w / 2, py - ph / 2);
    shape.holes.push(hole);
  }
  const g = new ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
  g.rotateY(Math.PI / 2);
  g.translate(-t / 2, 0, 0);
  g.scale(1, 1, -1);
  return g;
}

function membrane(kit: Kit, size: Vec3, ports: readonly Vec3[]): CustomBuild {
  kit.solid(membraneGeometry(size, ports), { tone: 0.5 });
  return { top: size[1] };
}

function windowShape(kit: Kit, size: Vec3, rects: readonly Rect[]): CustomBuild {
  const [w, h, d] = size;
  kit.box(size, { tone: 0.07 });
  const tiles = paneTiles(kit, { w: w - 0.24, h: h - 0.34, y: 0.12, z: d / 2 + TILE_DEPTH / 2 }, rects, () => ({
    holder: kit.solid(new BoxGeometry(1, 1, TILE_DEPTH), { tone: 0.72, castShadow: false }),
  }));
  return { top: h, tiles };
}

function screen(kit: Kit, size: Vec3): CustomBuild {
  const [w, h, d] = size;
  kit.box(size, { tone: 0.4 });
  const sw = w * 0.86;
  const sd = d * 0.8;
  kit.lines(rectOutline(0, h + 0.002, 0, sw, sd));
  const rows = 9;
  const rowLines = Array.from({ length: rows }, (_, i) => {
    const len = 0.25 + (((i * 7919) % 97) / 97) * 0.65;
    return kit.lines([-sw / 2 + 0.12, h + 0.004, 0, -sw / 2 + 0.12 + (sw - 0.24) * len, h + 0.004, 0], { opacity: 0.55, dash: 0 });
  });
  let scroll = 0;
  kit.animate((dt) => {
    scroll += dt * 1.6;
    const step = sd / (rows + 1);
    rowLines.forEach((row, i) => {
      let z = -sd / 2 + step * (i + 1) - (scroll % 1) * step;
      if (z < -sd / 2 + step * 0.5) z += step * rows;
      row.position.z = z;
    });
  });
  return { top: h };
}

function dome(kit: Kit, r: number): CustomBuild {
  kit.solid(new SphereGeometry(r, 12, 3, 0, Math.PI * 2, 0, Math.PI / 2), { tone: 0.5, glass: true });
  kit.lines(ring(r, 0.004, 64));
  return { top: r };
}

function cluster(kit: Kit, parts: readonly ClusterPart[]): CustomBuild {
  let top = 1;
  for (const p of parts) {
    const made = clusterPart(p);
    const mesh = kit.solid(made.geometry, { tone: 0.55, at: p.offset });
    top = Math.max(top, p.offset[1] + made.height);
    if (made.extra) mesh.add(kit.lines(made.extra));
  }
  return { top };
}

function clusterPart(p: ClusterPart): { geometry: BufferGeometry; height: number; extra?: number[] } {
  const s = p.shape;
  if (s.kind === "block") {
    const [w, h, d] = s.size;
    return { geometry: new BoxGeometry(w, h, d).translate(0, h / 2, 0), height: h, extra: rectOutline(0, h + 0.002, 0, w * 0.7, d * 0.7) };
  }
  if (s.kind === "drum") {
    return { geometry: new CylinderGeometry(s.radius, s.radius, s.height, 40).translate(0, s.height / 2, 0), height: s.height, extra: ring(s.radius * 0.7, s.height + 0.002, 36) };
  }
  const [w, h, d] = s.size;
  const gap = d / Math.max(s.count - 1, 1);
  const extra: number[] = [];
  for (let i = 0; i < s.count - 1; i++) extra.push(...rectFrame(w, h, -d / 2 + gap * i));
  return { geometry: new BoxGeometry(w, h, 0.04).translate(0, h / 2, d / 2), height: h, extra };
}

function rectFrame(w: number, h: number, z: number): number[] {
  const [x0, x1] = [-w / 2, w / 2];
  return [x0, 0, z, x1, 0, z, x1, 0, z, x1, h, z, x1, h, z, x0, h, z, x0, h, z, x0, 0, z];
}

