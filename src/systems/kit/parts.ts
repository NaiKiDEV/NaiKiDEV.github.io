import { Box3, Vector3, type Group } from "three";
import { createPiece, type PieceHandle } from "../../scene/pieces";
import { breathe } from "./breathe";
import { clamp01, easeInOut, easeOut, mix } from "./ease";
import type { SystemPiece } from "./types";

const TRAVEL = 0.8;
const RISE = 0.5;
const SINK = 0.26;
const FLAT = 0.001;
const SETTLE = 0.7;
const PER_TASK = 3;

export interface Part {
  readonly spec: SystemPiece;
  readonly box: Box3;
  x: number;
  z: number;
  height: number;
  present: boolean;
}

export interface PartSet {
  readonly all: ReadonlyMap<string, Part>;
  readonly list: readonly Part[];
  arrange(places: ReadonlyMap<string, { x: number; z: number }>, present: ReadonlySet<string>, instant: boolean, wait: number): void;
  highlight(ids: readonly string[], on: boolean): void;
  update(dt: number): { moving: boolean; share: number | null };
}

interface Moving extends Part {
  handle: PieceHandle;
  from: { x: number; z: number };
  to: { x: number; z: number };
  growth: { from: number; to: number; t: number; wait: number };
  lit: number;
}

export async function createParts(root: Group, specs: readonly SystemPiece[], reducedMotion: boolean): Promise<PartSet> {
  const parts = new Map<string, Moving>();
  for (const [i, spec] of specs.entries()) {
    if (i > 0 && i % PER_TASK === 0) await breathe();
    const handle = createPiece(spec, { reducedMotion });
    root.add(handle.group);
    const box = handle.bounds(new Box3());
    handle.setPresence(0);
    handle.settle();
    parts.set(spec.id, { spec, handle, box, x: 0, z: 0, height: 0, present: false, from: { x: 0, z: 0 }, to: { x: 0, z: 0 }, growth: { from: 0, to: 0, t: 1, wait: 0 }, lit: 0 });
  }
  const list = [...parts.values()];
  let travelled = 1;
  let calm = 0;

  function show(part: Moving): void {
    const { group } = part.handle;
    const visible = part.height > FLAT;
    if (visible !== group.visible) {
      part.handle.setPresence(visible ? 1 : 0);
      part.handle.settle();
    }
    group.scale.y = Math.max(part.height, FLAT);
    group.position.x = part.x;
    group.position.z = part.z;
  }

  return {
    all: parts,
    list,
    arrange(places, present, instant, wait) {
      for (const part of list) {
        const place = places.get(part.spec.id);
        const was = part.present;
        part.present = present.has(part.spec.id);
        if (place) {
          const still = part.height <= FLAT || instant;
          part.from = still ? { ...place } : { x: part.x, z: part.z };
          part.to = { ...place };
          if (still) {
            part.x = place.x;
            part.z = place.z;
          }
        } else {
          part.from = { x: part.x, z: part.z };
          part.to = { ...part.from };
        }
        const to = part.present ? 1 : 0;
        if (instant) {
          part.height = to;
          part.growth = { from: to, to, t: 1, wait: 0 };
        } else if (was !== part.present) part.growth = { from: part.height, to, t: 0, wait: part.present ? wait : 0 };
        show(part);
      }
      travelled = instant ? 1 : 0;
      calm = 0;
    },
    highlight(ids, on) {
      for (const part of list) part.lit = on && ids.includes(part.spec.id) ? 1 : 0;
      calm = 0;
    },
    update(dt) {
      let moving = false;
      const wasTravelling = travelled < 1;
      if (!wasTravelling && calm > SETTLE) return { moving: false, share: null };
      if (wasTravelling) {
        travelled = clamp01(travelled + dt / TRAVEL);
        const e = easeInOut(travelled);
        for (const part of list) {
          part.x = mix(part.from.x, part.to.x, e);
          part.z = mix(part.from.z, part.to.z, e);
        }
        moving = true;
      }
      for (const part of list) {
        const g = part.growth;
        if (g.t < 1) {
          moving = true;
          if (g.wait > 0) g.wait -= dt;
          else {
            g.t = clamp01(g.t + dt / (g.to > g.from ? RISE : SINK));
            part.height = mix(g.from, g.to, g.to > g.from ? easeOut(g.t) : g.t * g.t);
          }
        }
        show(part);
        part.handle.setLook({ focus: 0, ghost: 0, hover: part.lit * 0.9 });
        part.handle.update(dt, 1);
      }
      calm = moving ? 0 : calm + dt;
      return { moving: moving || calm <= SETTLE, share: wasTravelling ? easeInOut(travelled) : null };
    },
  };
}

export function corners(part: Part, x: number, z: number, margin = 0): Vector3[] {
  const { min, max } = part.box;
  return Array.from({ length: 8 }, (_, i) => new Vector3(x + (i & 1 ? max.x + margin : min.x - margin), i & 2 ? max.y : 0, z + (i & 4 ? max.z + margin : min.z - margin)));
}

export function roundCorners(part: Part, x: number, z: number, margin = 0): Vector3[] {
  const r = (part.box.max.x - part.box.min.x) / 2 + margin;
  return Array.from({ length: 40 }, (_, i) => {
    const angle = ((i >> 1) / 20) * Math.PI * 2;
    return new Vector3(x + Math.cos(angle) * r, i & 1 ? part.box.max.y : 0, z + Math.sin(angle) * r);
  });
}
