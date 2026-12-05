import type { TopicId } from "../../data/topics";
import type { PieceSpec, Vec3 } from "../../scene/types";
import type { Plan, SimContext } from "./sim";
import type { LampRegistry } from "./lamps";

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
  bend?: Vec3;
  dashed?: boolean;
}

export interface Drawing {
  pieces: readonly SystemPiece[];
  wires: readonly Wire[];
  view: Vec3;
  portraitView: Vec3;
  lamp: { position: Vec3; target: Vec3; angle: number };
  lamps: LampRegistry;
}

export interface Layout {
  pieces: readonly string[];
  wires: readonly (readonly [string, string])[];
}

export interface PoolDef {
  id: string;
  piece: string;
  size: number;
  pile?: "side" | "top";
  lamps?: boolean;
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
  fill?: number;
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
