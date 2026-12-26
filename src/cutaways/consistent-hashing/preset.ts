import type { Change } from "./cluster.ts";
import type { Method } from "./placement.ts";

export type Measure = "keys" | "requests";
export type Panel = "drawing" | "key" | "moves";

export interface HashPreset {
  readonly method: Method;
  readonly points?: number;
  readonly limit?: number;
  readonly large?: string;
  readonly copies?: number;
  readonly change?: Change;
  readonly key?: string;
  readonly measure?: Measure;
  readonly panel?: Panel;
}

export const TERMS = [
  "keys",
  "points",
  "arcs",
  "walk",
  "copies",
  "moved",
  "load",
  "even",
  "limit",
  "moves",
  "calc",
  "range",
  "hot",
] as const;
export type Term = (typeof TERMS)[number];
