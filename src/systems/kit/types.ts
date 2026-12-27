import type { TopicId } from "../../data/topics";
import type { PieceSpec, Vec3 } from "../../scene/types";
import type { Plan, SimContext } from "./sim";

export type Paint = "upload" | "read" | "job" | "hit" | "fail";

export interface SystemPiece extends PieceSpec {
  name: string;
  footprint: readonly [number, number];
  round?: boolean;
}

export interface Wire {
  from: string;
  to: string;
  lift?: number;
  dashed?: boolean;
  broken?: boolean;
}

export type Side = "above" | "below" | "left" | "right";

export type Spot = readonly [across: number, down: number];

export interface Arrangement {
  at: Readonly<Record<string, Spot>>;
  via?: Readonly<Record<string, Spot>>;
  sides?: Readonly<Record<string, readonly Side[]>>;
}

export type Shape = "dot" | "square" | "phone";

export type Face = "top" | "front";

export interface Seat {
  at: Vec3;
  width: number;
  height: number;
  face: Face;
  turn?: number;
}

export type Board =
  | { kind: "slots"; piece: string; pool: string; shape: Shape; seats: readonly Seat[] }
  | { kind: "calls"; piece: string; pools: readonly string[]; most: number; radius: number; y: number }
  | { kind: "lamps"; piece: string; partners: readonly string[]; seats: readonly Seat[] }
  | { kind: "pack"; piece: string; count: string; per: number; most: number; centre: Vec3; width: number; depth: number; partners: readonly string[] }
  | { kind: "stored"; piece: string; source: string; held: "count" | "fills"; per: number; most: number; y: number; spacing: number; paint: Paint };

export interface Crowd {
  piece: string;
  count: string;
  per: number;
  most: number;
  radius: number;
}

export interface Line {
  piece: string;
  pool: string;
  where: "around" | "top";
}

export interface LegendRow {
  shape: Shape | "line";
  text: string;
}

export interface Drawing {
  pieces: readonly SystemPiece[];
  wires: readonly Wire[];
  boards: readonly Board[];
  crowds: readonly Crowd[];
  lines: readonly Line[];
  waitingPerMark: number;
  plans: { wide: readonly Arrangement[]; tall: readonly Arrangement[] };
  legend: readonly LegendRow[];
}

export interface Layout {
  pieces: readonly string[];
  wires: readonly (readonly [string, string])[];
}

export interface PoolDef {
  id: string;
  piece: string;
  size: number;
}

export interface Source {
  kind: string;
  rate: number;
  paint: Paint;
  plan: (ctx: SimContext) => Plan;
}

export interface Snapshot {
  tags: Readonly<Record<string, TagStats>>;
  pools: Readonly<Record<string, PoolStats>>;
  rates: Readonly<Record<string, number>>;
  gauges: Readonly<Record<string, number>>;
}

export interface TagStats {
  p50: number;
  p95: number;
  failed: number;
  count: number;
}

export interface PoolStats {
  busy: number;
  size: number;
  waiting: number;
  use: number;
}

export interface Reading {
  label?: string;
  text: string;
  tone?: Paint | "hot";
}

export interface LedgerRow {
  label: string;
  tag: string;
  paint: Paint;
  slow?: number;
}

export interface Variant<Setup> {
  label: string;
  setup: Setup;
}

export interface Stage<Setup> {
  id: string;
  title: string;
  people: number;
  body: readonly string[];
  before?: Variant<Setup>;
  after: Variant<Setup>;
}

export interface Model<Setup> {
  seed: number;
  pools: readonly PoolDef[];
  sources(setup: Setup, people: number): readonly Source[];
  counts(setup: Setup, people: number): Readonly<Record<string, number>>;
  layout(setup: Setup): Layout;
  readings: Readonly<Record<string, (snap: Snapshot, setup: Setup, people: number) => readonly Reading[]>>;
}

export interface SystemDef<Setup> {
  slug: string;
  title: string;
  summary: string;
  topics: readonly TopicId[];
  drawing: Drawing;
  stages: readonly Stage<Setup>[];
  ledger: readonly LedgerRow[];
  model: Model<Setup>;
  scale: { min: number; max: number };
}
