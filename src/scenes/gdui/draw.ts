import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Path, Shape, type BufferAttribute, type BufferGeometry, type LineSegments } from "three";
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
  if (!merged) throw new Error("gdui: could not merge part geometries");
  return merged;
}

export function boxAt(w: number, h: number, d: number, x: number, y: number, z: number): BufferGeometry {
  return new BoxGeometry(w, h, d).translate(x, y + h / 2, z);
}

export function cylinderAt(r: number, h: number, x: number, y: number, z: number, segments = 32): BufferGeometry {
  return new CylinderGeometry(r, r, h, segments, 1).translate(x, y + h / 2, z);
}

export function notchedShape(w: number, h: number, notch: number): Shape {
  const [x0, y0, x1, y1] = [-w / 2, -h / 2, w / 2, h / 2];
  const s = new Shape();
  s.moveTo(x0, y0);
  s.lineTo(x1 - notch, y0);
  s.lineTo(x1, y0 + notch);
  s.lineTo(x1, y1);
  s.lineTo(x0 + notch, y1);
  s.lineTo(x0, y1 - notch);
  s.lineTo(x0, y0);
  return s;
}

export function notchedPlate(w: number, h: number, notch: number, depth: number): BufferGeometry {
  return new ExtrudeGeometry(notchedShape(w, h, notch), { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

export function frameGeometry(w: number, h: number, border: number, depth: number): BufferGeometry {
  const outer = new Shape();
  const [ow, oh] = [w / 2 + border, h / 2 + border];
  outer.moveTo(-ow, -oh);
  outer.lineTo(ow, -oh);
  outer.lineTo(ow, oh);
  outer.lineTo(-ow, oh);
  outer.lineTo(-ow, -oh);
  const hole = new Path();
  hole.moveTo(-w / 2, -h / 2);
  hole.lineTo(-w / 2, h / 2);
  hole.lineTo(w / 2, h / 2);
  hole.lineTo(w / 2, -h / 2);
  hole.lineTo(-w / 2, -h / 2);
  outer.holes.push(hole);
  return new ExtrudeGeometry(outer, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

export function notchedOutline(cx: number, cy: number, w: number, h: number, notch: number, z: number): number[] {
  const [x0, y0, x1, y1] = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
  return polyXY([x0, y0, x1 - notch, y0, x1, y0 + notch, x1, y1, x0 + notch, y1, x0, y1 - notch], z, true);
}

export function polyXY(points: readonly number[], z: number, closed = false): number[] {
  const out: number[] = [];
  const n = points.length / 2;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const j = (i + 1) % n;
    out.push(points[i * 2], points[i * 2 + 1], z, points[j * 2], points[j * 2 + 1], z);
  }
  return out;
}

export function rectXY(x0: number, y0: number, x1: number, y1: number, z: number): number[] {
  return polyXY([x0, y0, x1, y0, x1, y1, x0, y1], z, true);
}

export function hline(x0: number, x1: number, y: number, z: number): number[] {
  return [x0, y, z, x1, y, z];
}

export function circleXY(cx: number, cy: number, r: number, z: number, segments = 16): number[] {
  const pts: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return polyXY(pts, z, true);
}

export function arcXY(cx: number, cy: number, r: number, from: number, sweep: number, z: number, segments = 24): number[] {
  const pts: number[] = [];
  const steps = Math.max(Math.ceil(segments * Math.abs(sweep) / (Math.PI * 2)), 1);
  for (let i = 0; i <= steps; i++) {
    const a = from + (sweep * i) / steps;
    pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return polyXY(pts, z);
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

export const snap = (t: number): number => {
  const k = Math.min(Math.max(t, 0), 1);
  return k * k * k * (k * (k * 6 - 15) + 10);
};

export const approach = (value: number, target: number, step: number): number =>
  value < target ? Math.min(value + step, target) : Math.max(value - step, target);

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

export function turnY(local: readonly number[], angle: number): [number, number, number] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [local[0] * c + local[2] * s, local[1], -local[0] * s + local[2] * c];
}
