import { ALL, COUNT, DELETED, K, LIVE, VECTORS, matches, subset, type Point, type Vectors } from "./data.ts";
import { exact, recall, type Hit, type Measure } from "./exact.ts";
import { searchFlat, type FlatKind, type Step, type Visit } from "./graph.ts";
import { searchIvf } from "./ivf.ts";
import {
  FILTER_LIST,
  UPDATE_LIST,
  UPDATE_PROBES,
  codes,
  curves,
  flat,
  hnsw,
  hnswStates,
  ivf,
  ivfStates,
  marks,
  searchFiltered,
  type CellIndex,
  type Dot,
  type Filter,
  type State,
} from "./lab.ts";
import type { Mode } from "./preset.ts";
import { searchCodes, type Code, type Quantised } from "./quantise.ts";
import type { Task } from "./task.ts";

export type LinksAt = (id: number, layer: number) => readonly number[];

export interface GraphPart {
  readonly key: string;
  readonly layers: readonly (readonly number[])[];
  readonly links: LinksAt;
  readonly seen: readonly Step[];
  readonly walk: readonly Visit[];
}

export interface Shot {
  readonly mode: Mode;
  readonly vectors: Vectors;
  readonly query: Point;
  readonly measure: Measure;
  readonly truth: readonly Hit[];
  readonly hits: readonly Hit[];
  readonly order: readonly number[];
  readonly distances: number;
  readonly recall: number;
  readonly cells: (CellIndex & { readonly ranked: readonly number[]; readonly probed: readonly number[] }) | null;
  readonly graph: GraphPart | null;
  readonly codes: { readonly z: Quantised; readonly ranked: readonly number[]; readonly rescored: number } | null;
  readonly allowed: Uint8Array | null;
  readonly deleted: Uint8Array | null;
  readonly added: number;
}

export interface Setup {
  readonly mode: Mode;
  readonly a: string;
  readonly b: string;
}

type Curves = typeof curves;

export function needs(s: Setup): readonly Task<unknown>[] {
  switch (s.mode) {
    case "exact":
      return [];
    case "ivf":
      return [ivf[s.a as keyof typeof ivf]];
    case "graph":
      return [flat[s.a as FlatKind]];
    case "hnsw":
      return [hnsw[s.a as keyof typeof hnsw]];
    case "quantised":
      return [codes[s.a as Code]];
    case "filtered":
      return [hnsw["6"]];
    case "updated":
      return [s.a === "ivf" ? ivfStates[s.b as State] : hnswStates[s.b as State]];
  }
}

export function curveOf(s: Setup): Task<readonly Dot[]> {
  switch (s.mode) {
    case "exact":
      return curves.exact;
    case "ivf":
      return curves.ivf[s.a as keyof Curves["ivf"]];
    case "graph":
      return curves.graph[s.a as FlatKind];
    case "hnsw":
      return curves.hnsw[s.a as keyof Curves["hnsw"]];
    case "quantised":
      return curves.quantised[s.a as Code];
    case "filtered":
      return curves.filtered[s.b as keyof Curves["filtered"]];
    case "updated":
      return curves.updated[s.a as keyof Curves["updated"]];
  }
}

export function currentDot(s: Setup): string {
  return s.mode === "filtered" ? s.a : s.b;
}

function layersOf(count: number, layer: (at: number) => number[]): number[][] {
  return Array.from({ length: count }, (_, l) => layer(l));
}

const layerCache = new WeakMap<object, readonly (readonly number[])[]>();

function cached(key: object, make: () => readonly (readonly number[])[]): readonly (readonly number[])[] {
  const known = layerCache.get(key);
  if (known) return known;
  const made = make();
  layerCache.set(key, made);
  return made;
}

export function shoot(s: Setup, query: Point): Shot | null {
  if (needs(s).some((t) => t.value === null)) return null;
  const base = {
    mode: s.mode,
    vectors: VECTORS,
    query,
    measure: "euclidean" as Measure,
    cells: null,
    graph: null,
    codes: null,
    allowed: null,
    deleted: null,
    added: COUNT,
  };
  switch (s.mode) {
    case "exact": {
      const measure = s.a as Measure;
      const vectors = subset(VECTORS, Number(s.b));
      const r = exact(vectors, query, K, null, measure);
      return { ...base, ...r, vectors, measure, truth: r.hits, recall: 1 };
    }
    case "ivf": {
      const index = ivf[s.a as keyof typeof ivf].value!;
      const truth = exact(VECTORS, query).hits;
      const r = searchIvf(index.ivf, VECTORS, query, Number(s.b));
      return { ...base, ...r, truth, recall: recall(r.hits, truth), cells: { ...index, ranked: r.ranked, probed: r.probed } };
    }
    case "graph": {
      const g = flat[s.a as FlatKind].value!;
      const truth = exact(VECTORS, query).hits;
      const r = searchFlat(g, VECTORS, query, Number(s.b), marks);
      const layers = cached(g, () => [Array.from({ length: COUNT }, (_, i) => i)]);
      return { ...base, ...r, truth, recall: recall(r.hits, truth), graph: { key: `flat-${s.a}`, layers, links: (id) => g.links[id]!, seen: r.seen, walk: r.walk } };
    }
    case "hnsw": {
      const h = hnsw[s.a as keyof typeof hnsw].value!;
      const truth = exact(VECTORS, query).hits;
      const r = h.search(query, Number(s.b));
      const layers = cached(h, () => layersOf(h.top + 1, (l) => h.layer(l)));
      return { ...base, ...r, truth, recall: recall(r.hits, truth), graph: { key: `hnsw-${s.a}`, layers, links: (id, l) => h.links[id]![l]!, seen: r.seen, walk: r.walk } };
    }
    case "quantised": {
      const z = codes[s.a as Code].value!;
      const truth = exact(VECTORS, query).hits;
      const r = searchCodes(z, VECTORS, query, Number(s.b));
      return { ...base, ...r, truth, recall: recall(r.hits, truth), codes: { z, ranked: r.ranked, rescored: r.rescored } };
    }
    case "filtered": {
      const h = hnsw["6"].value!;
      const allowed = matches(Number(s.b));
      const truth = exact(VECTORS, query, K, allowed).hits;
      const r = searchFiltered(h, s.a as Filter, allowed, query);
      return { ...base, hits: r.hits, order: r.order, distances: r.distances, truth, recall: recall(r.hits, truth), allowed };
    }
    case "updated": {
      const old = s.b === "built";
      const vectors = old ? VECTORS : ALL;
      const live = old ? null : LIVE;
      const truth = exact(vectors, query, K, live).hits;
      const extra = { vectors, truth, deleted: old ? null : DELETED };
      if (s.a === "ivf") {
        const index = ivfStates[s.b as State].value!;
        const r = searchIvf(index.ivf, vectors, query, UPDATE_PROBES, live);
        return { ...base, ...extra, ...r, recall: recall(r.hits, truth), cells: { ...index, ranked: r.ranked, probed: r.probed } };
      }
      const h = hnswStates[s.b as State].value!;
      const r = h.search(query, UPDATE_LIST, live);
      const layers = cached(h, () => layersOf(h.top + 1, (l) => h.layer(l)));
      return { ...base, ...extra, ...r, recall: recall(r.hits, truth), graph: { key: `updated-${s.b}`, layers, links: (id, l) => h.links[id]![l]!, seen: r.seen, walk: r.walk } };
    }
  }
}

export { FILTER_LIST };
