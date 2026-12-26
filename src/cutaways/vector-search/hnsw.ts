import { K, random, type Point, type Random, type Vectors } from "./data.ts";
import { nearer, squared, type Hit } from "./exact.ts";
import { Marks, pickSpread, report, walk, type GraphResult, type Trace } from "./graph.ts";

export const BUILD_LIST = 100;

export class Hnsw {
  readonly links: number[][][] = [];
  readonly m: number;
  entry = -1;
  private readonly v: Vectors;
  private readonly rnd: Random;
  private readonly scale: number;
  private readonly marks: Marks;

  constructor(v: Vectors, m: number, seed = 3) {
    this.v = v;
    this.m = m;
    this.rnd = random(seed);
    this.scale = 1 / Math.log(m);
    this.marks = new Marks(v.count);
  }

  get top(): number {
    return this.entry < 0 ? -1 : this.links[this.entry]!.length - 1;
  }

  layer(at: number): number[] {
    const ids: number[] = [];
    this.links.forEach((l, id) => {
      if (l.length > at) ids.push(id);
    });
    return ids;
  }

  private find(q: Point, entries: readonly Hit[], size: number, layer: number, allowed: Uint8Array | null, trace: Trace | null): Hit[] {
    return walk(this.v, (id) => this.links[id]![layer]!, q, entries, size, this.marks, allowed, trace, layer);
  }

  insert(id: number): void {
    const { v } = this;
    const level = Math.floor(-Math.log(1 - this.rnd()) * this.scale);
    const q = { x: v.xs[id]!, y: v.ys[id]! };
    const own: number[][] = Array.from({ length: level + 1 }, () => []);
    const top = this.top;
    this.links[id] = own;
    if (top < 0) {
      this.entry = id;
      return;
    }
    let near: readonly Hit[] = [{ id: this.entry, d: squared(v, this.entry, q) }];
    for (let l = top; l > level; l--) near = this.find(q, near, 1, l, null, null);
    for (let l = Math.min(top, level); l >= 0; l--) {
      near = this.find(q, near, BUILD_LIST, l, null, null);
      own[l] = pickSpread(v, id, near, this.m);
      const limit = l === 0 ? this.m * 2 : this.m;
      for (const n of own[l]!) {
        const back = this.links[n]![l]!;
        back.push(id);
        if (back.length <= limit) continue;
        const p = { x: v.xs[n]!, y: v.ys[n]! };
        const sorted = back.map((b) => ({ id: b, d: squared(v, b, p) })).sort(nearer);
        this.links[n]![l] = pickSpread(v, n, sorted, limit);
      }
    }
    if (level > top) this.entry = id;
  }

  search(q: Point, size: number, allowed: Uint8Array | null = null, k = K): GraphResult {
    const trace: Trace = { distances: 1, seen: [{ layer: this.top, node: this.entry, from: -1 }], walk: [] };
    let near: Hit[] = [{ id: this.entry, d: squared(this.v, this.entry, q) }];
    for (let l = this.top; l > 0; l--) near = this.find(q, near, 1, l, null, trace);
    return report(this.find(q, near, Math.max(size, k), 0, allowed, trace), trace, k);
  }
}

export function* buildHnsw(v: Vectors, ids: readonly number[], m: number): Generator<void, Hnsw> {
  const index = new Hnsw(v, m);
  for (const id of ids) {
    index.insert(id);
    yield;
  }
  return index;
}
