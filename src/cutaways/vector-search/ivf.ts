import { HALF, K, random, type Point, type Vectors } from "./data.ts";
import { Nearest, nearer, squared, type Hit, type SearchResult } from "./exact.ts";

export interface Ivf {
  readonly centres: readonly Point[];
  readonly lists: readonly (readonly number[])[];
}

export interface IvfResult extends SearchResult {
  readonly ranked: readonly number[];
  readonly probed: readonly number[];
}

const ROUNDS = 40;

function closest(centres: readonly Point[], x: number, y: number): number {
  let best = 0;
  let least = Infinity;
  centres.forEach((c, i) => {
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < least) {
      least = d;
      best = i;
    }
  });
  return best;
}

export function* kmeans(v: Vectors, ids: readonly number[], count: number, seed: number): Generator<void, Point[]> {
  const rnd = random(seed);
  const at = (id: number): Point => ({ x: v.xs[id]!, y: v.ys[id]! });
  const centres: Point[] = [at(ids[Math.floor(rnd() * ids.length)]!)];
  const gap = Float64Array.from(ids, (id) => squared(v, id, centres[0]!));
  while (centres.length < count) {
    let pick = rnd() * gap.reduce((n, d) => n + d, 0);
    let chosen = ids.length - 1;
    for (let i = 0; i < ids.length; i++) {
      pick -= gap[i]!;
      if (pick < 0) {
        chosen = i;
        break;
      }
    }
    const c = at(ids[chosen]!);
    centres.push(c);
    ids.forEach((id, i) => (gap[i] = Math.min(gap[i]!, squared(v, id, c))));
  }
  for (let round = 0; round < ROUNDS; round++) {
    const sx = new Float64Array(count);
    const sy = new Float64Array(count);
    const n = new Int32Array(count);
    for (const id of ids) {
      const c = closest(centres, v.xs[id]!, v.ys[id]!);
      sx[c]! += v.xs[id]!;
      sy[c]! += v.ys[id]!;
      n[c]!++;
    }
    let moved = 0;
    for (let c = 0; c < count; c++) {
      if (!n[c]) continue;
      const next = { x: sx[c]! / n[c]!, y: sy[c]! / n[c]! };
      moved = Math.max(moved, Math.hypot(next.x - centres[c]!.x, next.y - centres[c]!.y));
      centres[c] = next;
    }
    if (moved < 1e-4) break;
    yield;
  }
  return centres;
}

export function fillLists(v: Vectors, ids: readonly number[], centres: readonly Point[]): Ivf {
  const lists: number[][] = centres.map(() => []);
  for (const id of ids) lists[closest(centres, v.xs[id]!, v.ys[id]!)]!.push(id);
  return { centres, lists };
}

export function* buildIvf(v: Vectors, ids: readonly number[], count: number, seed = 5): Generator<void, Ivf> {
  return fillLists(v, ids, yield* kmeans(v, ids, count, seed));
}

export function searchIvf(ivf: Ivf, v: Vectors, q: Point, probes: number, allowed: Uint8Array | null = null, k = K): IvfResult {
  const byCentre: Hit[] = ivf.centres.map((c, id) => ({ id, d: (c.x - q.x) ** 2 + (c.y - q.y) ** 2 })).sort(nearer);
  const ranked = byCentre.map((h) => h.id);
  const probed = ranked.slice(0, probes);
  const best = new Nearest(k);
  const order: number[] = [];
  for (const list of probed) {
    for (const id of ivf.lists[list]!) {
      order.push(id);
      const d = Math.sqrt(squared(v, id, q));
      if (!allowed || allowed[id]) best.add(id, d);
    }
  }
  return { hits: best.hits, order, distances: ivf.centres.length + order.length, ranked, probed };
}

export function cells(centres: readonly Point[]): Point[][] {
  return centres.map((c, i) => {
    let shape: Point[] = [
      { x: -HALF, y: -HALF },
      { x: HALF, y: -HALF },
      { x: HALF, y: HALF },
      { x: -HALF, y: HALF },
    ];
    centres.forEach((o, j) => {
      if (i === j || !shape.length) return;
      const nx = o.x - c.x;
      const ny = o.y - c.y;
      const limit = (o.x * o.x + o.y * o.y - c.x * c.x - c.y * c.y) / 2;
      const side = (p: Point): number => p.x * nx + p.y * ny - limit;
      const next: Point[] = [];
      shape.forEach((p, n) => {
        const r = shape[(n + 1) % shape.length]!;
        const a = side(p);
        const b = side(r);
        if (a <= 0) next.push(p);
        if (a < 0 !== b < 0 && a !== b) {
          const t = a / (a - b);
          if (t > 0 && t < 1) next.push({ x: p.x + (r.x - p.x) * t, y: p.y + (r.y - p.y) * t });
        }
      });
      shape = next;
    });
    return shape;
  });
}
