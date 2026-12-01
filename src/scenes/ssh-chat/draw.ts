import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Path, Shape, TorusGeometry, type BufferAttribute, type BufferGeometry, type LineSegments } from "three";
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
  if (!merged) throw new Error("ssh-chat: could not merge part geometries");
  return merged;
}

export function boxAt(w: number, h: number, d: number, x: number, y: number, z: number): BufferGeometry {
  return new BoxGeometry(w, h, d).translate(x, y + h / 2, z);
}

export function cylinderAt(r: number, h: number, x: number, y: number, z: number, segments = 28): BufferGeometry {
  return new CylinderGeometry(r, r, h, segments, 1).translate(x, y + h / 2, z);
}

export function frameXY(w: number, h: number, border: number, depth: number): BufferGeometry {
  const outer = new Shape();
  outer.moveTo(-w / 2, -h / 2);
  outer.lineTo(w / 2, -h / 2);
  outer.lineTo(w / 2, h / 2);
  outer.lineTo(-w / 2, h / 2);
  outer.lineTo(-w / 2, -h / 2);
  const hole = new Path();
  const [iw, ih] = [w / 2 - border, h / 2 - border];
  hole.moveTo(-iw, -ih);
  hole.lineTo(-iw, ih);
  hole.lineTo(iw, ih);
  hole.lineTo(iw, -ih);
  hole.lineTo(-iw, -ih);
  outer.holes.push(hole);
  return new ExtrudeGeometry(outer, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

export function keyGeometry(teeth: readonly number[]): BufferGeometry {
  const bow = new TorusGeometry(0.085, 0.026, 6, 18).rotateX(Math.PI / 2).translate(-0.17, 0.026, 0);
  const shaft = boxAt(0.3, 0.045, 0.045, 0.02, 0.004, 0);
  const bits = teeth.map((depth, i) => boxAt(0.045, 0.04, depth, 0.07 + i * 0.055, 0.006, 0.022 + depth / 2));
  return merge([bow, shaft, ...bits]);
}

export function rectXY(x0: number, y0: number, x1: number, y1: number, z: number): number[] {
  return [x0, y0, z, x1, y0, z, x1, y0, z, x1, y1, z, x1, y1, z, x0, y1, z, x0, y1, z, x0, y0, z];
}

export function rectXZ(x0: number, z0: number, x1: number, z1: number, y: number): number[] {
  return [x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0];
}

export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function wordsAlongX(x0: number, length: number, y: number, z: number, rand: () => number, gap = 0.03): number[] {
  const out: number[] = [];
  let x = x0;
  const end = x0 + length;
  while (x < end - 0.01) {
    const w = Math.min(0.03 + rand() * 0.1, end - x);
    out.push(x, y, z, x + w, y, z);
    x += w + gap;
  }
  return out;
}

export function liveLines(kit: Kit, capacity: number, options: { opacity?: number } = {}): { object: LineSegments; set(points: readonly number[]): void } {
  const object = kit.lines(new Array<number>(capacity * 6).fill(0), { opacity: options.opacity, dash: 0 });
  object.frustumCulled = false;
  const position = object.geometry.getAttribute("position") as BufferAttribute;
  const buffer = position.array as Float32Array;
  return {
    object,
    set(points) {
      const n = Math.min(points.length, buffer.length);
      for (let i = 0; i < n; i++) buffer[i] = points[i];
      position.needsUpdate = true;
      object.geometry.setDrawRange(0, n / 3);
    },
  };
}

export const smooth = (t: number): number => {
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
};

export const approach = (value: number, target: number, step: number): number =>
  value < target ? Math.min(value + step, target) : Math.max(value - step, target);
