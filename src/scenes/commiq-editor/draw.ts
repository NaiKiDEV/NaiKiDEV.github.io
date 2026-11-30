
import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Path, Shape, type BufferAttribute, type BufferGeometry, type LineSegments } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Kit } from "../../scene/types";

export function merge(parts: readonly BufferGeometry[]): BufferGeometry {
  const flat = parts.map((g) => {
    const plain = g.index ? g.toNonIndexed() : g;
    plain.clearGroups();
    return plain;
  });
  const merged = mergeGeometries(flat, false);
  if (!merged) throw new Error("commiq-editor: could not merge part geometries");
  return merged;
}

export function boxAt(w: number, h: number, d: number, x: number, y: number, z: number): BufferGeometry {
  return new BoxGeometry(w, h, d).translate(x, y + h / 2, z);
}

export function cylinderAt(r: number, h: number, x: number, y: number, z: number, segments = 40): BufferGeometry {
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
  return new ExtrudeGeometry(outer, { depth, bevelEnabled: false });
}


export function rectXY(x0: number, y0: number, x1: number, y1: number, z: number): number[] {
  return [x0, y0, z, x1, y0, z, x1, y0, z, x1, y1, z, x1, y1, z, x0, y1, z, x0, y1, z, x0, y0, z];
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

export function hatchXY(x0: number, y0: number, x1: number, y1: number, z: number, rows: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= rows; i++) out.push(...hline(x0, x1, y0 + ((y1 - y0) * i) / rows, z));
  return out;
}

export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function wordsXY(x0: number, length: number, y: number, z: number, rand: () => number, gap = 0.03): number[] {
  const out: number[] = [];
  let x = x0;
  const end = x0 + length;
  while (x < end - 0.01) {
    const w = Math.min(0.04 + rand() * 0.14, end - x);
    out.push(...hline(x, x + w, y, z));
    x += w + gap;
  }
  return out;
}

export function dashedRectXY(x0: number, y0: number, x1: number, y1: number, z: number, dash = 0.06, gap = 0.045): number[] {
  const out: number[] = [];
  const run = (ax: number, ay: number, bx: number, by: number): void => {
    const length = Math.hypot(bx - ax, by - ay);
    const [ux, uy] = [(bx - ax) / length, (by - ay) / length];
    for (let s = 0; s < length; s += dash + gap) {
      const e = Math.min(s + dash, length);
      out.push(ax + ux * s, ay + uy * s, z, ax + ux * e, ay + uy * e, z);
    }
  };
  run(x0, y0, x1, y0);
  run(x1, y0, x1, y1);
  run(x1, y1, x0, y1);
  run(x0, y1, x0, y0);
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
