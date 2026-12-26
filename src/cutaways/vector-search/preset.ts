import { SHARES } from "./data.ts";
import { MEASURES } from "./exact.ts";
import { FLAT } from "./graph.ts";
import { CODES } from "./quantise.ts";

export const MODES = ["exact", "ivf", "graph", "hnsw", "quantised", "filtered", "updated"] as const;
export type Mode = (typeof MODES)[number];

export const MODE_LABEL: Record<Mode, string> = {
  exact: "Exact",
  ivf: "IVF",
  graph: "Graph",
  hnsw: "HNSW",
  quantised: "Quantised",
  filtered: "Filtered",
  updated: "Updated",
};

export interface Setting {
  readonly label: string;
  readonly options: readonly { readonly id: string; readonly label: string }[];
}

const plain = (ids: readonly (number | string)[]): Setting["options"] => ids.map((id) => ({ id: String(id), label: Number(id).toLocaleString("en-US") }));
const named = (ids: readonly string[], labels: readonly string[]): Setting["options"] => ids.map((id, i) => ({ id, label: labels[i]! }));

export const SETTINGS: Record<Mode, readonly [Setting, Setting]> = {
  exact: [
    { label: "Distance", options: named(MEASURES, ["Euclidean", "Cosine", "Dot product"]) },
    { label: "Vectors", options: plain([300, 600, 1200]) },
  ],
  ivf: [
    { label: "Lists", options: plain([16, 36, 64]) },
    { label: "Lists probed", options: plain([1, 2, 4, 8]) },
  ],
  graph: [
    { label: "Links", options: named(FLAT, ["4 nearest", "8 nearest", "Spread out"]) },
    { label: "Search list", options: plain([10, 40, 160]) },
  ],
  hnsw: [
    { label: "Links", options: named(["3", "6", "12"], ["3 per vector", "6", "12"]) },
    { label: "Search list", options: plain([10, 20, 40, 80]) },
  ],
  quantised: [
    { label: "Code", options: named(CODES, ["8-bit", "4-bit", "Product", "Binary"]) },
    { label: "Rescored", options: named(["0", "20", "50", "100"], ["None", "20", "50", "100"]) },
  ],
  filtered: [
    { label: "Filter", options: named(["after", "before", "during"], ["After", "Before", "During"]) },
    { label: "Matching", options: SHARES.map((s) => ({ id: String(s), label: `${Math.round(s * 100)}%` })) },
  ],
  updated: [
    { label: "Index", options: named(["ivf", "hnsw"], ["IVF", "HNSW"]) },
    { label: "State", options: named(["built", "updated", "rebuilt"], ["As built", "Updated", "Rebuilt"]) },
  ],
};

export const TERMS = [
  "query",
  "true",
  "missed",
  "returned",
  "compared",
  "distances",
  "recall",
  "cells",
  "searched",
  "lists",
  "links",
  "route",
  "layers",
  "codes",
  "ranking",
  "rescored",
  "matches",
  "added",
  "deleted",
] as const;

export interface VectorPreset {
  readonly mode: Mode;
  readonly a: string;
  readonly b: string;
  readonly query: readonly [number, number];
}
