import { ring } from "../shaders/scene.ts";

type V3 = [number, number, number];
type V2 = [number, number];
type Vertex = { p: V3; n: V3; uv: V2 };

function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function push(out: number[], a: Vertex, b: Vertex, c: Vertex): void {
  const e1: V3 = [b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]];
  const e2: V3 = [c.p[0] - a.p[0], c.p[1] - a.p[1], c.p[2] - a.p[2]];
  const f = cross(e1, e2);
  const n = a.n;
  const order = f[0] * n[0] + f[1] * n[1] + f[2] * n[2] >= 0 ? [a, b, c] : [a, c, b];
  for (const v of order) out.push(...v.p, ...v.n, ...v.uv);
}

function halves(y: number, near: number, far: number, half: number, scale: number): Float32Array {
  const out: number[] = [];
  const up: V3 = [0, 1, 0];
  const at = (x: number, z: number): Vertex => ({ p: [x, y, z], n: up, uv: [x * scale, -z * scale] });
  for (const side of [-1, 1]) {
    const on = at(side * half, near);
    const of = at(side * half, far);
    const inn = at(0, near);
    const inf = at(0, far);
    push(out, on, inn, inf);
    push(out, of, on, inf);
  }
  return new Float32Array(out);
}

export function floor(): Float32Array {
  return halves(-0.3, 2.2, -16, 9, 0.5);
}

export function slab(): Float32Array {
  return halves(-0.3, 1.4, -3.2, 1.9, 0.25);
}

export function tube(radius = 0.5, height = 1.3, around = 20): Float32Array {
  const out: number[] = [];
  const at = (i: number, top: boolean): Vertex => {
    const a = (i / around) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return { p: [radius * c, top ? height / 2 : -height / 2, radius * s], n: [c, 0, s], uv: [(i / around) * 4, top ? 1 : 0] };
  };
  for (let i = 0; i < around; i++) {
    const a = at(i, false);
    const b = at(i + 1, false);
    const c = at(i + 1, true);
    const d = at(i, true);
    push(out, a, b, c);
    push(out, a, c, d);
  }
  return new Float32Array(out);
}

function card(out: number[], cx: number, cy: number, hw: number, hh: number, z: number): void {
  const n: V3 = [0, 0, 1];
  const v = (x: number, y: number, u: number, w: number): Vertex => ({ p: [cx + x * hw, cy + y * hh, z], n, uv: [u, w] });
  const a = v(-1, -1, 0, 1);
  const b = v(1, -1, 1, 1);
  const c = v(1, 1, 1, 0);
  const d = v(-1, 1, 0, 0);
  push(out, a, b, c);
  push(out, a, c, d);
}

export function cards(count = 8): Float32Array {
  const out: number[] = [];
  for (let k = 0; k < count; k++) card(out, -0.36 + k * 0.1, 0.32 - k * 0.09, 0.5, 0.46, 0.1 + k * 0.1);
  return new Float32Array(out);
}

export function sprites(): Float32Array {
  const out: number[] = [];
  const list: [number, number, number][] = [
    [-0.34, 0.18, 0.42],
    [0.06, 0.3, 0.5],
    [0.3, -0.12, 0.46],
    [-0.12, -0.26, 0.4],
    [-0.5, -0.36, 0.3],
    [0.52, 0.42, 0.28],
  ];
  for (const [x, y, r] of list) card(out, x, y, r, r, 0.5);
  return new Float32Array(out);
}

export const MESHES = { ring: () => ring(0.78, 0.3, 28, 11), floor, slab, tube, cards, sprites } as const;
