import { K, type Point, type Vectors } from "./data.ts";

export const MEASURES = ["euclidean", "cosine", "dot"] as const;
export type Measure = (typeof MEASURES)[number];

export interface Hit {
  readonly id: number;
  readonly d: number;
}

export interface SearchResult {
  readonly hits: readonly Hit[];
  readonly order: readonly number[];
  readonly distances: number;
}

export function squared(v: Vectors, id: number, q: Point): number {
  const dx = v.xs[id]! - q.x;
  const dy = v.ys[id]! - q.y;
  return dx * dx + dy * dy;
}

export function measured(measure: Measure, v: Vectors, id: number, q: Point): number {
  if (measure === "euclidean") return Math.sqrt(squared(v, id, q));
  const x = v.xs[id]!;
  const y = v.ys[id]!;
  const dot = x * q.x + y * q.y;
  if (measure === "dot") return -dot;
  const size = Math.hypot(x, y) * Math.hypot(q.x, q.y);
  return size === 0 ? 1 : 1 - dot / size;
}

export function nearer(a: Hit, b: Hit): number {
  return a.d - b.d || a.id - b.id;
}

export class Nearest {
  readonly hits: Hit[] = [];
  private readonly size: number;

  constructor(size: number) {
    this.size = size;
  }

  get full(): boolean {
    return this.hits.length >= this.size;
  }

  get worst(): number {
    return this.full ? this.hits[this.hits.length - 1]!.d : Infinity;
  }

  add(id: number, d: number): void {
    const hit = { id, d };
    if (this.full && nearer(hit, this.hits[this.hits.length - 1]!) >= 0) return;
    let lo = 0;
    let hi = this.hits.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (nearer(this.hits[mid]!, hit) < 0) lo = mid + 1;
      else hi = mid;
    }
    this.hits.splice(lo, 0, hit);
    if (this.hits.length > this.size) this.hits.pop();
  }
}

export function exact(v: Vectors, q: Point, k = K, allowed: Uint8Array | null = null, measure: Measure = "euclidean"): SearchResult {
  const best = new Nearest(k);
  const order: number[] = [];
  for (let id = 0; id < v.count; id++) {
    if (allowed && !allowed[id]) continue;
    order.push(id);
    best.add(id, measured(measure, v, id, q));
  }
  return { hits: best.hits, order, distances: order.length };
}

export function recall(found: readonly Hit[], truth: readonly Hit[]): number {
  if (!truth.length) return 1;
  const ids = new Set(found.map((h) => h.id));
  return truth.filter((h) => ids.has(h.id)).length / truth.length;
}
