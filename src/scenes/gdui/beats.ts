import { BoxGeometry, BufferAttribute, BufferGeometry, EdgesGeometry, Float32BufferAttribute, LineSegments, Mesh, Vector3, type Object3D } from "three";
import { ACCENT, INK, lineMaterial, surfaceMaterial } from "../../scene/materials";
import type { Beat, BeatContext, Vec3 } from "../../scene/types";
import { notchedPlate, smooth, turnY } from "./draw";
import { GAME_PORTS } from "./game";
import { OPENING, OPENING_CENTER } from "./halftone";
import { AT, shared, world } from "./layout";
import { REACT_TURN, socketLocal } from "./react";
import { cardTopLocal, SKINS_PORTS } from "./skins";

const DIM_TICK = 0.06;

function dimensionLines(a: Vec3, b: Vec3, rise: Vec3, opacity = 1): LineSegments {
  const [ax, ay, az] = a;
  const [bx, by, bz] = b;
  const [rx, ry, rz] = rise;
  const pa = [ax + rx, ay + ry, az + rz];
  const pb = [bx + rx, by + ry, bz + rz];
  const along = new Vector3(bx - ax, by - ay, bz - az).normalize().multiplyScalar(DIM_TICK);
  const up = new Vector3(rx, ry, rz).normalize().multiplyScalar(DIM_TICK);
  const points = [
    ax, ay, az, pa[0] + up.x, pa[1] + up.y, pa[2] + up.z,
    bx, by, bz, pb[0] + up.x, pb[1] + up.y, pb[2] + up.z,
    pa[0] - along.x * 2, pa[1] - along.y * 2, pa[2] - along.z * 2, pb[0] + along.x * 2, pb[1] + along.y * 2, pb[2] + along.z * 2,
    pa[0] - along.x - up.x, pa[1] - along.y - up.y, pa[2] - along.z - up.z, pa[0] + along.x + up.x, pa[1] + along.y + up.y, pa[2] + along.z + up.z,
    pb[0] - along.x - up.x, pb[1] - along.y - up.y, pb[2] - along.z - up.z, pb[0] + along.x + up.x, pb[1] + along.y + up.y, pb[2] + along.z + up.z,
  ];
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
  const lines = new LineSegments(geometry, lineMaterial({ color: ACCENT, opacity }));
  lines.computeLineDistances();
  lines.frustumCulled = false;
  return lines;
}

function fade(object: Object3D, opacity: number): void {
  object.traverse((node) => {
    const material = (node as LineSegments).material as { uniforms?: { uOpacity?: { value: number } } } | undefined;
    if (material?.uniforms?.uOpacity) material.uniforms.uOpacity.value = opacity;
  });
}

const PAIRS = [1, 7, 6, 2, 10, 15];
const PAIR_SECONDS = 1.5;
const LINK_SEGMENTS = 28;

function linkLine(rise = 1.2): { lines: LineSegments; set(a: Vector3, b: Vector3, reach: number): void } {
  const positions = new Float32Array(LINK_SEGMENTS * 6);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  const lines = new LineSegments(geometry, lineMaterial({ color: ACCENT, opacity: 1, dash: 0.16 }));
  lines.frustumCulled = false;
  const at = new Vector3();
  const mid = new Vector3();
  const late = new Vector3();
  const point = (a: Vector3, b: Vector3, u: number, out: Vector3): Vector3 => {
    mid.copy(a).lerp(b, 0.5).setY(Math.max(a.y, b.y) + rise);
    late.copy(mid).lerp(b, u);
    return out.copy(a).lerp(mid, u).lerp(late, u);
  };
  return {
    lines,
    set(a, b, reach) {
      const shown = Math.round(LINK_SEGMENTS * reach);
      for (let i = 0; i < LINK_SEGMENTS; i++) {
        const u0 = i / LINK_SEGMENTS;
        const u1 = (i + 1) / LINK_SEGMENTS;
        point(a, b, u0, at).toArray(positions, i * 6);
        point(a, b, u1, at).toArray(positions, i * 6 + 3);
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.setDrawRange(0, shown * 2);
      lines.computeLineDistances();
    },
  };
}

export function pairBeat(ctx: BeatContext): Beat {
  ctx.setFlowRate("actions", 2.5);
  ctx.setFlowRate("classes", 0.6);
  const link = linkLine();
  ctx.add(link.lines);
  const socket = new Vector3();
  const card = new Vector3();
  const origin = new Vector3(...AT.react);
  let t = 0;
  return {
    update(dt) {
      t += dt;
      const step = Math.floor(t / PAIR_SECONDS);
      const index = PAIRS[step % PAIRS.length];
      shared.pair = index;
      socket.fromArray(turnY(socketLocal(index), REACT_TURN)).add(origin);
      card.fromArray(world("skins", cardTopLocal(index)));
      link.set(socket, card, smooth(((t % PAIR_SECONDS) / PAIR_SECONDS) * 2.2));
    },
    dispose() {
      shared.pair = -1;
    },
  };
}

export function sweepBeat(ctx: BeatContext): Beat {
  shared.sweeping = true;
  ctx.setFlowRate("transition", 2);
  const [cx, cy, cz] = world("halftone", OPENING_CENTER);
  const top = cy + OPENING.h / 2 + OPENING.border;
  const callout = dimensionLines([cx - OPENING.w / 2, top, cz], [cx + OPENING.w / 2, top, cz], [0, 0.32, 0]);
  ctx.add(callout);
  let t = 0;
  return {
    update(dt) {
      t += dt;
      fade(callout, smooth(t / 0.8));
    },
    dispose() {
      shared.sweeping = false;
    },
  };
}

interface Flyer {
  mesh: Mesh;
  trail: ReturnType<typeof linkLine>;
  from: Vector3;
  to: Vector3;
  start: number;
  duration: number;
  landsAs: number;
  scale: number;
}

const HARVEST_LOOP = 8;

function flyer(ctx: BeatContext, w: number, h: number, from: Vec3, to: Vec3, timing: { start: number; duration: number; scale: number }, landsAs: number): Flyer {
  const geometry = notchedPlate(w, h, Math.min(w, h) * 0.25, 0.03);
  const mesh = new Mesh(geometry, surfaceMaterial(0.84));
  mesh.castShadow = true;
  mesh.add(new LineSegments(new EdgesGeometry(geometry), lineMaterial({ color: ACCENT, opacity: 1 })));
  ctx.add(mesh);
  mesh.visible = false;
  const trail = linkLine(2.4);
  ctx.add(trail.lines);
  return { mesh, trail, from: new Vector3(...from), to: new Vector3(...to), ...timing, landsAs };
}

export function harvestBeat(ctx: BeatContext): Beat {
  shared.harvested = 0;
  const drop = world("skins", SKINS_PORTS.drop);
  const flyers = [
    flyer(ctx, 0.3, 0.13, world("game", GAME_PORTS.statChip), [drop[0] - 0.3, drop[1], drop[2] - 0.15], { start: 2.6, duration: 3.2, scale: 3.4 }, 1),
    flyer(ctx, 0.84, 0.12, world("game", GAME_PORTS.banner), [drop[0] + 0.2, drop[1] + 0.2, drop[2]], { start: 0.9, duration: 2.8, scale: 1.8 }, 2),
  ];
  const at = new Vector3();
  const mid = new Vector3();
  const late = new Vector3();
  let t = 0;
  return {
    update(dt) {
      t += dt;
      if (t > HARVEST_LOOP) {
        t = 0;
        shared.harvested = 0;
      }
      for (const f of flyers) {
        const k = Math.min(Math.max((t - f.start) / f.duration, 0), 1);
        const e = smooth(k);
        mid.copy(f.from).lerp(f.to, 0.5).setY(Math.max(f.from.y, f.to.y) + 2.4);
        late.copy(mid).lerp(f.to, e);
        at.copy(f.from).lerp(mid, e).lerp(late, e);
        f.mesh.position.copy(at);
        f.mesh.scale.setScalar(1 + (f.scale - 1) * e);
        f.mesh.visible = k > 0 && k < 1;
        f.trail.set(f.from, f.to, k > 0 && k < 1 ? e : 0);
        if (k >= 1 && shared.harvested < f.landsAs) shared.harvested = f.landsAs;
      }
    },
    dispose() {
      shared.harvested = 2;
    },
  };
}

const TILE = { w: 0.12, d: 0.24, quiet: 0.04, loud: 0.42, pitch: 0.17, speed: 1.0 };
const LANE = { x0: -4.3, x1: -1.7, z: 3.3 };

export function framesBeat(ctx: BeatContext): Beat {
  ctx.setFlowRate("snapshots", 0.8);
  const quiet = surfaceMaterial(0.3);
  const loud = surfaceMaterial(0.82);
  const quietLine = lineMaterial({ color: INK, opacity: 0.45 });
  const loudLine = lineMaterial({ color: ACCENT, opacity: 1 });
  const geometry = new BoxGeometry(TILE.w, 1, TILE.d).translate(0, 0.5, 0);
  const edges = new EdgesGeometry(geometry);
  const count = Math.ceil((LANE.x1 - LANE.x0) / TILE.pitch) + 1;
  const tiles = Array.from({ length: count }, (_, i) => {
    const mesh = new Mesh(geometry, quiet);
    const outline = new LineSegments(edges, quietLine);
    mesh.add(outline);
    mesh.position.set(LANE.x1 - i * TILE.pitch, 0, LANE.z);
    mesh.scale.y = TILE.quiet;
    ctx.add(mesh);
    return { mesh, outline };
  });
  let seen = shared.snapshots;
  return {
    update(dt) {
      for (const tile of tiles) {
        tile.mesh.position.x += dt * TILE.speed;
        if (tile.mesh.position.x <= LANE.x1) continue;
        tile.mesh.position.x -= count * TILE.pitch;
        const changed = shared.snapshots !== seen;
        seen = shared.snapshots;
        tile.mesh.material = changed ? loud : quiet;
        tile.outline.material = changed ? loudLine : quietLine;
        tile.mesh.scale.y = changed ? TILE.loud : TILE.quiet;
      }
      for (const tile of tiles) tile.mesh.visible = tile.mesh.position.x >= LANE.x0;
    },
    dispose() {
      for (const material of [quiet, loud, quietLine, loudLine]) material.dispose();
    },
  };
}
