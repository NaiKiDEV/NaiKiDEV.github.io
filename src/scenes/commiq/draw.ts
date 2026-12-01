import { BoxGeometry, CylinderGeometry, type BufferAttribute, type BufferGeometry, type LineSegments } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Kit } from "../../scene/types";

export function merge(parts: readonly BufferGeometry[]): BufferGeometry {
  const flat = parts.map((g) => {
    const plain = g.index ? g.toNonIndexed() : g;
    plain.clearGroups();
    return plain;
  });
  const merged = mergeGeometries(flat, false);
  if (!merged) throw new Error("commiq: could not merge part geometries");
  return merged;
}

export function boxAt(w: number, h: number, d: number, x: number, y: number, z: number): BufferGeometry {
  return new BoxGeometry(w, h, d).translate(x, y + h / 2, z);
}

export function cylinderAt(r: number, h: number, x: number, y: number, z: number, segments = 32): BufferGeometry {
  return new CylinderGeometry(r, r, h, segments, 1).translate(x, y + h / 2, z);
}

export function rectXY(x0: number, y0: number, x1: number, y1: number, z: number): number[] {
  return [x0, y0, z, x1, y0, z, x1, y0, z, x1, y1, z, x1, y1, z, x0, y1, z, x0, y1, z, x0, y0, z];
}

export function rectXZ(x0: number, z0: number, x1: number, z1: number, y: number): number[] {
  return [x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0];
}

export function smooth(t: number): number {
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
}

export function approach(value: number, target: number, step: number): number {
  return value < target ? Math.min(value + step, target) : Math.max(value - step, target);
}

export function liveLines(kit: Kit, capacity: number, opacity = 0.9): { object: LineSegments; set(points: readonly number[]): void } {
  const object = kit.lines(new Array<number>(capacity * 6).fill(0), { opacity, dash: 0 });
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
