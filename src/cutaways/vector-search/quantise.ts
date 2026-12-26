import { HALF, K, random, type Point, type Vectors } from "./data.ts";
import { Nearest, nearer, squared, type Hit, type SearchResult } from "./exact.ts";

export const CODES = ["scalar8", "scalar4", "product", "binary"] as const;
export type Code = (typeof CODES)[number];

export interface Quantised {
  readonly code: Code;
  readonly bits: number;
  readonly levels: readonly [Float64Array, Float64Array];
  readonly codes: readonly [Uint8Array, Uint8Array];
}

export interface QuantisedResult extends SearchResult {
  readonly ranked: readonly number[];
  readonly rescored: number;
}

const PER_NUMBER: Record<Code, number> = { scalar8: 8, scalar4: 4, product: 4, binary: 1 };

function even(values: Float32Array, count: number): Float64Array {
  const lo = values.reduce((a, b) => Math.min(a, b), Infinity);
  const hi = values.reduce((a, b) => Math.max(a, b), -Infinity);
  return Float64Array.from({ length: count }, (_, i) => lo + ((i + 0.5) * (hi - lo)) / count);
}

function nearestLevel(levels: Float64Array, value: number): number {
  let best = 0;
  for (let i = 1; i < levels.length; i++) if (Math.abs(levels[i]! - value) < Math.abs(levels[best]! - value)) best = i;
  return best;
}

function learned(values: Float32Array, count: number, seed: number): Float64Array {
  const rnd = random(seed);
  const sorted = Float32Array.from(values).sort();
  const levels = Float64Array.from({ length: count }, (_, i) => sorted[Math.floor(((i + rnd()) / count) * sorted.length)]!);
  for (let round = 0; round < 60; round++) {
    const sum = new Float64Array(count);
    const n = new Int32Array(count);
    for (const v of values) {
      const l = nearestLevel(levels, v);
      sum[l]! += v;
      n[l]!++;
    }
    let moved = 0;
    for (let i = 0; i < count; i++) {
      if (!n[i]) continue;
      const next = sum[i]! / n[i]!;
      moved = Math.max(moved, Math.abs(next - levels[i]!));
      levels[i] = next;
    }
    if (moved < 1e-5) break;
  }
  return levels.sort();
}

export function quantise(v: Vectors, code: Code): Quantised {
  const bits = PER_NUMBER[code];
  const make = (values: Float32Array, seed: number): Float64Array => {
    if (code === "binary") return Float64Array.of(-HALF / 2, HALF / 2);
    return code === "product" ? learned(values, 2 ** bits, seed) : even(values, 2 ** bits);
  };
  const levels = [make(v.xs, 17), make(v.ys, 19)] as const;
  const encode = (values: Float32Array, l: Float64Array): Uint8Array => Uint8Array.from(values, (x) => nearestLevel(l, x));
  return { code, bits: bits * 2, levels, codes: [encode(v.xs, levels[0]), encode(v.ys, levels[1])] };
}

export function decoded(z: Quantised, id: number): Point {
  return { x: z.levels[0][z.codes[0][id]!]!, y: z.levels[1][z.codes[1][id]!]! };
}

export function searchCodes(z: Quantised, v: Vectors, q: Point, rescore: number, k = K): QuantisedResult {
  const tableX = z.levels[0].map((l) => (l - q.x) ** 2);
  const tableY = z.levels[1].map((l) => (l - q.y) ** 2);
  const order: number[] = [];
  const approx: Hit[] = [];
  for (let id = 0; id < v.count; id++) {
    order.push(id);
    approx.push({ id, d: tableX[z.codes[0][id]!]! + tableY[z.codes[1][id]!]! });
  }
  const ranked = approx.sort(nearer).map((h) => h.id);
  if (!rescore) return { hits: approx.slice(0, k).map((h) => ({ id: h.id, d: Math.sqrt(h.d) })), order, distances: order.length, ranked, rescored: 0 };
  const best = new Nearest(k);
  for (const id of ranked.slice(0, rescore)) best.add(id, Math.sqrt(squared(v, id, q)));
  return { hits: best.hits, order, distances: order.length + rescore, ranked, rescored: rescore };
}
