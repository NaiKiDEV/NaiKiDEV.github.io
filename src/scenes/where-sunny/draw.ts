import { BoxGeometry, CylinderGeometry, Mesh, type BufferGeometry, type Object3D } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Kit } from "../../scene/types";

export interface Lamp {
  pulse(strength?: number): void;
}

export function merge(parts: readonly BufferGeometry[]): BufferGeometry {
  const flat = parts.map((g) => {
    const plain = g.index ? g.toNonIndexed() : g;
    plain.clearGroups();
    return plain;
  });
  const merged = mergeGeometries(flat, false);
  if (!merged) throw new Error("where-sunny: could not merge part geometries");
  return merged;
}

export function boxAt(w: number, h: number, d: number, x: number, y: number, z: number): BufferGeometry {
  return new BoxGeometry(w, h, d).translate(x, y + h / 2, z);
}

export function cylinderAt(r: number, h: number, x: number, y: number, z: number, segments = 32): BufferGeometry {
  return new CylinderGeometry(r, r, h, segments, 1).translate(x, y + h / 2, z);
}

export function circleY(x: number, y: number, z: number, r: number, segments = 24): number[] {
  const out: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const b = ((i + 1) / segments) * Math.PI * 2;
    out.push(x + Math.cos(a) * r, y, z + Math.sin(a) * r, x + Math.cos(b) * r, y, z + Math.sin(b) * r);
  }
  return out;
}

export function rectXY(x0: number, y0: number, x1: number, y1: number, z: number): number[] {
  return [x0, y0, z, x1, y0, z, x1, y0, z, x1, y1, z, x1, y1, z, x0, y1, z, x0, y1, z, x0, y0, z];
}

export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export const smooth = (t: number): number => {
  const k = Math.min(Math.max(t, 0), 1);
  return k * k * (3 - 2 * k);
};

export const approach = (value: number, target: number, step: number): number =>
  value < target ? Math.min(value + step, target) : Math.max(value - step, target);

export function weighted(weights: readonly number[], r: number): number {
  const total = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  for (let i = 0; i < weights.length; i++) {
    acc += weights[i] / total;
    if (r < acc) return i;
  }
  return weights.length - 1;
}

export function carryLamps(kit: Kit, holder: Object3D): void {
  let done = false;
  kit.animate(() => {
    if (done) return;
    done = true;
    const lamps = kit.group.children.find((c) => c instanceof Mesh && "uDim" in ((c.material as { uniforms?: object }).uniforms ?? {}));
    if (lamps) holder.add(lamps);
  });
}
