import { BoxGeometry, CylinderGeometry, Shape, ExtrudeGeometry, Path, TorusGeometry, type BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { DIAL_SECONDS } from "./layout";

export function merge(parts: readonly BufferGeometry[]): BufferGeometry {
  const flat = parts.map((g) => {
    const plain = g.index ? g.toNonIndexed() : g;
    plain.clearGroups();
    return plain;
  });
  const merged = mergeGeometries(flat, false);
  if (!merged) throw new Error("ts-ctx: could not merge part geometries");
  return merged;
}

export function boxAt(w: number, h: number, d: number, x: number, y: number, z: number): BufferGeometry {
  return new BoxGeometry(w, h, d).translate(x, y + h / 2, z);
}

export function cylinderAt(r: number, h: number, x: number, y: number, z: number, segments = 32): BufferGeometry {
  return new CylinderGeometry(r, r, h, segments, 1).translate(x, y + h / 2, z);
}

export function rodX(r: number, x0: number, x1: number, y: number, z: number, segments = 16): BufferGeometry {
  return new CylinderGeometry(r, r, x1 - x0, segments, 1).rotateZ(Math.PI / 2).translate((x0 + x1) / 2, y, z);
}

export function rodZ(r: number, z0: number, z1: number, x: number, y: number, segments = 16): BufferGeometry {
  return new CylinderGeometry(r, r, z1 - z0, segments, 1).rotateX(Math.PI / 2).translate(x, y, (z0 + z1) / 2);
}

export function hookGeometry(radius: number, tube: number): BufferGeometry {
  return new TorusGeometry(radius, tube, 6, 18, Math.PI * 1.45).rotateZ(Math.PI * 0.78);
}

export function circleXZ(cx: number, y: number, cz: number, r: number, segments = 32): number[] {
  const out: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const b = ((i + 1) / segments) * Math.PI * 2;
    out.push(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r, cx + Math.cos(b) * r, y, cz + Math.sin(b) * r);
  }
  return out;
}

export function rectXZ(x0: number, z0: number, x1: number, z1: number, y: number): number[] {
  return [x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0];
}

export function dialPoint(seconds: number, r: number, y: number): [number, number, number] {
  const a = (seconds / DIAL_SECONDS) * Math.PI * 2;
  return [Math.sin(a) * r, y, -Math.cos(a) * r];
}

export function keyGeometry(teeth: readonly number[]): BufferGeometry {
  const bow = new Shape();
  bow.absarc(0, 0, 0.11, 0, Math.PI * 2, false);
  const hole = new Path();
  hole.absarc(0, 0, 0.055, 0, Math.PI * 2, true);
  bow.holes.push(hole);
  const flat = new ExtrudeGeometry(bow, { depth: 0.03, bevelEnabled: false, curveSegments: 16 }).rotateX(-Math.PI / 2);
  const blade = boxAt(0.36, 0.03, 0.05, 0.27, 0, 0);
  const bits = teeth.map((depth, i) => boxAt(0.035, 0.03, depth, 0.2 + i * 0.05, 0, 0.025 + depth / 2));
  return merge([flat, blade, ...bits]);
}

export const smooth = (t: number): number => {
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
};
