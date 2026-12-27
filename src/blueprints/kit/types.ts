import type { TopicId } from "../../data/topics";

export type PieceShape = "box" | "core" | "store" | "external" | "actor" | "port";

export type ArrowKind = "call" | "depends" | "event";

export type Tone = "write" | "read" | "event" | "fail" | "ok";

export type Lens = "calls" | "depends";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Piece {
  id: string;
  label: string;
  sub?: string;
  shape?: PieceShape;
  sheet?: boolean;
}

export interface Region {
  id: string;
  label: string;
}

export interface RegionPlace extends Box {
  round?: number;
  label?: "start" | "middle" | "end";
  labelAt?: "top" | "bottom";
  quiet?: boolean;
}

export type Side = "top" | "right" | "bottom" | "left";

export interface Route {
  out: Side;
  in: Side;
  outAt?: number;
  inAt?: number;
  mid?: number;
}

export interface Arrow {
  id: string;
  from: string;
  to: string;
  kind: ArrowKind;
  label?: string;
  bend?: number;
  route?: Route;
}

export interface Variant {
  id: string;
  label: string;
  pieces: Readonly<Record<string, Box>>;
  regions: Readonly<Record<string, RegionPlace>>;
  arrows: readonly string[];
  labels?: Readonly<Record<string, string>>;
  subs?: Readonly<Record<string, string>>;
  arrowLabels?: Readonly<Record<string, string>>;
  routes?: Readonly<Record<string, Route>>;
}

export interface Snippet {
  lang: string;
  code: string;
}

export interface Section {
  id: string;
  title: string;
  body: readonly string[];
  variant?: string;
  lens?: Lens;
  focus?: readonly string[];
  play?: string;
  snippet?: Snippet;
}

export interface ScenarioMeta {
  id: string;
  label: string;
  tone: Tone;
  variants?: readonly string[];
}

export interface CompareRow {
  label: string;
  values: Readonly<Record<string, string>>;
}

export interface BlueprintMeta {
  slug: string;
  title: string;
  summary: string;
  topics: readonly TopicId[];
  order: number;
}

export interface Blueprint extends BlueprintMeta {
  size: { w: number; h: number };
  intro: readonly string[];
  pieces: readonly Piece[];
  regions: readonly Region[];
  arrows: readonly Arrow[];
  variants: readonly Variant[];
  sections: readonly Section[];
  scenarios: readonly ScenarioMeta[];
  compare?: { title: string; rows: readonly CompareRow[] };
  related?: readonly { label: string; href: string }[];
}

export type CellTone = Tone | "muted" | "strong";

export interface Row {
  key: string;
  cells: readonly string[];
  tone?: CellTone;
  struck?: boolean;
  open?: boolean;
}

export interface Column {
  w: number;
  label?: string;
  end?: boolean;
}

export interface RowsPart {
  kind: "rows";
  id: string;
  title?: string;
  count?: string;
  columns: readonly Column[];
  rows: readonly Row[];
  max?: number;
  keep?: "first" | "last";
}

export type CellFill = "empty" | "half" | "full" | "cross" | "dash";

export interface Cell {
  key: string;
  fill?: CellFill;
  tone?: CellTone;
  text?: string;
}

export interface CellsPart {
  kind: "cells";
  id: string;
  title?: string;
  count?: string;
  cells: readonly Cell[];
  size: { w: number; h: number };
  gap?: number;
  per?: number;
}

export interface LinePart {
  kind: "line";
  id: string;
  text: string;
  value?: string;
  tone?: CellTone;
}

export interface DrawPart {
  kind: "draw";
  id: string;
  h: number;
  state: unknown;
  draw: (host: SVGGElement, w: number, h: number, before: unknown) => void;
}

export type Part = RowsPart | CellsPart | LinePart | DrawPart;

export type View = Readonly<Record<string, readonly Part[]>>;

export interface HopOptions {
  back?: boolean;
  tone?: Tone;
  ms?: number;
  carry?: string;
}

export interface RunContext {
  readonly variant: string;
  readonly signal: AbortSignal;
  hop(arrow: string, label: string, options?: HopOptions): Promise<void>;
  mark(piece: string, text: string, tone?: Tone): void;
  wait(ms: number): Promise<void>;
}

export type Runner = (ctx: RunContext) => Promise<void>;

export interface BlueprintRuntime {
  scenarios: Readonly<Record<string, Runner>>;
  reset?: () => void;
  marks?: (variant: string) => Readonly<Record<string, string>>;
  view?: (variant: string) => View;
}
