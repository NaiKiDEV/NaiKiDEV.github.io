import {
  ADDED,
  ALL,
  COUNT,
  DELETED,
  K,
  LATER_QUERIES,
  LIVE,
  QUERIES,
  VECTORS,
  matches,
  random,
  type Point,
} from "./data.ts";
import { exact, recall, type Hit, type SearchResult } from "./exact.ts";
import { Marks, buildFlat, searchFlat, type FlatGraph, type FlatKind } from "./graph.ts";
import { buildHnsw, type Hnsw } from "./hnsw.ts";
import { buildIvf, cells, fillLists, searchIvf, type Ivf } from "./ivf.ts";
import { quantise, searchCodes, type Code, type Quantised } from "./quantise.ts";
import { Task, type Work } from "./task.ts";

export interface Dot {
  readonly id: string;
  readonly recall: number;
  readonly distances: number;
}

export interface CellIndex {
  readonly ivf: Ivf;
  readonly shapes: readonly (readonly Point[])[];
}

export interface Spread {
  readonly dimensions: number;
  readonly shares: Float64Array;
  readonly nearest: number;
}

export const FILTER_LIST = 40;
export const UPDATE_LISTS = 36;
export const UPDATE_PROBES = 2;
export const UPDATE_LINKS = 6;
export const UPDATE_LIST = 20;
export const DIMENSIONS = [16, 128, 1024] as const;

const FIRST = Array.from({ length: COUNT }, (_, i) => i);
const EVERY = Array.from({ length: COUNT + ADDED }, (_, i) => i);
const KEPT = EVERY.filter((id) => !DELETED[id]);
export const marks = new Marks(COUNT + ADDED);

function record<K2 extends string, T>(keys: readonly K2[], make: (key: K2) => T): Record<K2, T> {
  return Object.fromEntries(keys.map((k) => [k, make(k)])) as Record<K2, T>;
}

function* sweep(ids: readonly string[], queries: readonly Point[], truth: (i: number) => readonly Hit[], search: (id: string, q: Point) => SearchResult): Work<readonly Dot[]> {
  const dots: Dot[] = [];
  for (const id of ids) {
    let found = 0;
    let distances = 0;
    for (let i = 0; i < queries.length; i++) {
      const r = search(id, queries[i]!);
      found += recall(r.hits, truth(i));
      distances += r.distances;
      if (i % 4 === 3) yield;
    }
    dots.push({ id, recall: found / queries.length, distances: distances / queries.length });
  }
  return dots;
}

function* truths(search: (q: Point) => SearchResult, queries: readonly Point[]): Work<readonly (readonly Hit[])[]> {
  const out: (readonly Hit[])[] = [];
  for (const q of queries) {
    out.push(search(q).hits);
    yield;
  }
  return out;
}

export const truth = new Task(() => truths((q) => exact(VECTORS, q), QUERIES));
export const laterTruth = new Task(() => truths((q) => exact(ALL, q, K, LIVE), LATER_QUERIES));

function* withCells(work: Work<Ivf>): Work<CellIndex> {
  const ivf = yield* work;
  yield;
  return { ivf, shapes: cells(ivf.centres) };
}

export const LISTS = ["16", "36", "64"] as const;
export const ivf = record(LISTS, (n) => new Task(() => withCells(buildIvf(VECTORS, FIRST, Number(n)))));

export const FLATS: readonly FlatKind[] = ["nearest4", "nearest8", "spread"];
export const flat: Record<FlatKind, Task<FlatGraph>> = record(FLATS, (k) => new Task(() => buildFlat(VECTORS, k)));

export const LINKS = ["3", "6", "12"] as const;
export const hnsw = record(LINKS, (m) => new Task<Hnsw>(() => buildHnsw(VECTORS, FIRST, Number(m))));

export const CODE_IDS: readonly Code[] = ["scalar8", "scalar4", "product", "binary"];
export const codes: Record<Code, Task<Quantised>> = record(CODE_IDS, (c) =>
  new Task(function* (): Work<Quantised> {
    yield;
    return quantise(VECTORS, c);
  }),
);

export const STATES = ["built", "updated", "rebuilt"] as const;
export type State = (typeof STATES)[number];

export const ivfStates: Record<State, Task<CellIndex>> = {
  built: ivf["36"],
  updated: new Task(function* (): Work<CellIndex> {
    const old = yield* ivf["36"].wait();
    return { ivf: fillLists(ALL, EVERY, old.ivf.centres), shapes: old.shapes };
  }),
  rebuilt: new Task(() => withCells(buildIvf(ALL, KEPT, UPDATE_LISTS))),
};

export const hnswStates: Record<State, Task<Hnsw>> = {
  built: hnsw["6"],
  updated: new Task(() => buildHnsw(ALL, EVERY, UPDATE_LINKS)),
  rebuilt: new Task(() => buildHnsw(ALL, KEPT, UPDATE_LINKS)),
};

export const FILTERS = ["after", "before", "during"] as const;
export type Filter = (typeof FILTERS)[number];

export function searchFiltered(index: Hnsw, how: Filter, allowed: Uint8Array, q: Point): SearchResult & { readonly fetched: readonly Hit[] } {
  if (how === "before") return { ...exact(VECTORS, q, K, allowed), fetched: [] };
  if (how === "during") return { ...index.search(q, FILTER_LIST, allowed), fetched: [] };
  const all = index.search(q, FILTER_LIST, null, FILTER_LIST);
  return { ...all, hits: all.hits.filter((h) => allowed[h.id]).slice(0, K), fetched: all.hits };
}

const PROBES = ["1", "2", "3", "4", "6", "8", "12"];
const FLAT_LISTS = ["10", "20", "40", "80", "160"];
const HNSW_LISTS = ["10", "15", "20", "40", "80"];
const RESCORED = ["0", "20", "50", "100", "200"];

export const curves = {
  exact: new Task(function* (): Work<readonly Dot[]> {
    return ["300", "600", "1200"].map((id) => ({ id, recall: 1, distances: Number(id) }));
  }),
  ivf: record(LISTS, (n) =>
    new Task(function* (): Work<readonly Dot[]> {
      const t = yield* truth.wait();
      const index = yield* ivf[n].wait();
      return yield* sweep(PROBES, QUERIES, (i) => t[i]!, (id, q) => searchIvf(index.ivf, VECTORS, q, Number(id)));
    }),
  ),
  graph: record(FLATS, (k) =>
    new Task(function* (): Work<readonly Dot[]> {
      const t = yield* truth.wait();
      const g = yield* flat[k].wait();
      return yield* sweep(FLAT_LISTS, QUERIES, (i) => t[i]!, (id, q) => searchFlat(g, VECTORS, q, Number(id), marks));
    }),
  ),
  hnsw: record(LINKS, (m) =>
    new Task(function* (): Work<readonly Dot[]> {
      const t = yield* truth.wait();
      const index = yield* hnsw[m].wait();
      return yield* sweep(HNSW_LISTS, QUERIES, (i) => t[i]!, (id, q) => index.search(q, Number(id)));
    }),
  ),
  quantised: record(CODE_IDS, (c) =>
    new Task(function* (): Work<readonly Dot[]> {
      const t = yield* truth.wait();
      const z = yield* codes[c].wait();
      return yield* sweep(RESCORED, QUERIES, (i) => t[i]!, (id, q) => searchCodes(z, VECTORS, q, Number(id)));
    }),
  ),
  filtered: record(["0.02", "0.1", "0.4"], (s) =>
    new Task(function* (): Work<readonly Dot[]> {
      const allowed = matches(Number(s));
      const index = yield* hnsw["6"].wait();
      const t = yield* truths((q) => exact(VECTORS, q, K, allowed), QUERIES);
      return yield* sweep(FILTERS, QUERIES, (i) => t[i]!, (id, q) => searchFiltered(index, id as Filter, allowed, q));
    }),
  ),
  updated: {
    ivf: new Task(function* (): Work<readonly Dot[]> {
      const was = yield* truth.wait();
      const now = yield* laterTruth.wait();
      const out: Dot[] = [];
      for (const s of STATES) {
        const { ivf: index } = yield* ivfStates[s].wait();
        const old = s === "built";
        const search = (_: string, q: Point): SearchResult => searchIvf(index, old ? VECTORS : ALL, q, UPDATE_PROBES, old ? null : LIVE);
        out.push(...(yield* sweep([s], old ? QUERIES : LATER_QUERIES, (i) => (old ? was : now)[i]!, search)));
      }
      return out;
    }),
    hnsw: new Task(function* (): Work<readonly Dot[]> {
      const was = yield* truth.wait();
      const now = yield* laterTruth.wait();
      const out: Dot[] = [];
      for (const s of STATES) {
        const index = yield* hnswStates[s].wait();
        const old = s === "built";
        out.push(...(yield* sweep([s], old ? QUERIES : LATER_QUERIES, (i) => (old ? was : now)[i]!, (_, q) => index.search(q, UPDATE_LIST, old ? null : LIVE))));
      }
      return out;
    }),
  },
};

export const spreads = new Task(function* (): Work<readonly Spread[]> {
  const out: Spread[] = [];
  for (const dimensions of DIMENSIONS) {
    const rnd = random(dimensions);
    const query = Float64Array.from({ length: dimensions }, () => rnd());
    const distances = new Float64Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      let sum = 0;
      for (let d = 0; d < dimensions; d++) sum += (rnd() - query[d]!) ** 2;
      distances[i] = Math.sqrt(sum);
      if (i % 40 === 39) yield;
    }
    const farthest = distances.reduce((a, b) => Math.max(a, b), 0);
    const shares = distances.map((d) => d / farthest).sort();
    out.push({ dimensions, shares, nearest: shares[0]! });
  }
  return out;
});

export const TASKS: readonly Task<unknown>[] = [
  truth,
  spreads,
  curves.exact,
  ivf["36"],
  hnsw["6"],
  curves.ivf["36"],
  curves.hnsw["6"],
  flat.nearest4,
  curves.graph.nearest4,
  codes.product,
  codes.scalar4,
  curves.quantised.product,
  curves.quantised.scalar4,
  curves.filtered["0.1"],
  ivfStates.updated,
  curves.updated.ivf,
  ...LISTS.flatMap((n) => [ivf[n], curves.ivf[n]]),
  ...FLATS.flatMap((k) => [flat[k], curves.graph[k]]),
  ...LINKS.flatMap((m) => [hnsw[m], curves.hnsw[m]]),
  ...CODE_IDS.flatMap((c) => [codes[c], curves.quantised[c]]),
  curves.filtered["0.02"],
  curves.filtered["0.4"],
  hnswStates.updated,
  hnswStates.rebuilt,
  curves.updated.hnsw,
].filter((t, i, all) => all.indexOf(t) === i);
