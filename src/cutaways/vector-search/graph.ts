import { K, type Point, type Vectors } from "./data.ts";
import { Nearest, nearer, squared, type Hit, type SearchResult } from "./exact.ts";

export interface Step {
  readonly layer: number;
  readonly node: number;
  readonly from: number;
}

export interface Visit extends Step {
  readonly at: number;
}

export interface Trace {
  distances: number;
  readonly seen: Step[];
  readonly walk: Visit[];
}

export interface GraphResult extends SearchResult {
  readonly seen: readonly Step[];
  readonly walk: readonly Visit[];
}

export type LinksOf = (id: number) => readonly number[];

export class Marks {
  private readonly at: Int32Array;
  private round = 0;

  constructor(size: number) {
    this.at = new Int32Array(size);
  }

  clear(): void {
    this.round++;
  }

  take(id: number): boolean {
    if (this.at[id] === this.round) return false;
    this.at[id] = this.round;
    return true;
  }
}

export function walk(
  v: Vectors,
  links: LinksOf,
  q: Point,
  entries: readonly Hit[],
  size: number,
  marks: Marks,
  allowed: Uint8Array | null = null,
  trace: Trace | null = null,
  layer = 0,
): Hit[] {
  marks.clear();
  const best = new Nearest(size);
  const waiting: (Hit & { from: number })[] = [];
  for (const e of entries) {
    marks.take(e.id);
    waiting.push({ id: e.id, d: e.d, from: -1 });
    if (!allowed || allowed[e.id]) best.add(e.id, e.d);
  }
  waiting.sort((a, b) => nearer(b, a));
  while (waiting.length) {
    const c = waiting.pop()!;
    if (c.d > best.worst) break;
    trace?.walk.push({ layer, node: c.id, from: c.from, at: trace.seen.length });
    for (const n of links(c.id)) {
      if (!marks.take(n)) continue;
      const d = squared(v, n, q);
      if (trace) {
        trace.distances++;
        trace.seen.push({ layer, node: n, from: c.id });
      }
      if (best.full && d >= best.worst) continue;
      const next = { id: n, d, from: c.id };
      let i = waiting.length;
      while (i > 0 && nearer(waiting[i - 1]!, next) < 0) i--;
      waiting.splice(i, 0, next);
      if (!allowed || allowed[n]) best.add(n, d);
    }
  }
  return best.hits;
}

export function report(found: readonly Hit[], trace: Trace, k: number): GraphResult {
  return {
    hits: found.slice(0, k).map((h) => ({ id: h.id, d: Math.sqrt(h.d) })),
    order: [...new Set(trace.seen.map((s) => s.node))],
    distances: trace.distances,
    seen: trace.seen,
    walk: trace.walk,
  };
}

export const FLAT = ["nearest4", "nearest8", "spread"] as const;
export type FlatKind = (typeof FLAT)[number];

export interface FlatGraph {
  readonly links: readonly (readonly number[])[];
  readonly entry: number;
}

export function pickSpread(v: Vectors, base: number, candidates: readonly Hit[], size: number): number[] {
  const kept: number[] = [];
  for (const c of candidates) {
    if (kept.length >= size) break;
    if (c.id === base) continue;
    const p = { x: v.xs[c.id]!, y: v.ys[c.id]! };
    if (kept.every((k) => squared(v, k, p) >= c.d)) kept.push(c.id);
  }
  return kept;
}

function middle(v: Vectors): number {
  const mean = { x: v.xs.reduce((a, b) => a + b, 0) / v.count, y: v.ys.reduce((a, b) => a + b, 0) / v.count };
  const best = new Nearest(1);
  for (let id = 0; id < v.count; id++) best.add(id, squared(v, id, mean));
  return best.hits[0]!.id;
}

const CANDIDATES = 100;

export function* buildFlat(v: Vectors, kind: FlatKind): Generator<void, FlatGraph> {
  const links: Set<number>[] = Array.from({ length: v.count }, () => new Set());
  const size = kind === "nearest4" ? 4 : 8;
  for (let id = 0; id < v.count; id++) {
    const p = { x: v.xs[id]!, y: v.ys[id]! };
    const near = new Nearest(kind === "spread" ? CANDIDATES : size + 1);
    for (let o = 0; o < v.count; o++) near.add(o, squared(v, o, p));
    const chosen = kind === "spread" ? pickSpread(v, id, near.hits, size) : near.hits.map((h) => h.id).filter((o) => o !== id).slice(0, size);
    for (const o of chosen) {
      links[id]!.add(o);
      links[o]!.add(id);
    }
    yield;
  }
  return { links: links.map((l) => [...l]), entry: middle(v) };
}

export function searchFlat(g: FlatGraph, v: Vectors, q: Point, size: number, marks: Marks, allowed: Uint8Array | null = null, k = K): GraphResult {
  const trace: Trace = { distances: 1, seen: [{ layer: 0, node: g.entry, from: -1 }], walk: [] };
  const found = walk(v, (id) => g.links[id]!, q, [{ id: g.entry, d: squared(v, g.entry, q) }], Math.max(size, k), marks, allowed, trace);
  return report(found, trace, k);
}
