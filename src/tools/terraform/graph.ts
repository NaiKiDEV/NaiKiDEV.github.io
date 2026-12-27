import type { Row } from "./compare.ts";
import type { Plan, StepKind } from "./model.ts";

export type NodeKind = StepKind | "still";

export interface GraphNode {
  readonly key: string;
  readonly row: string;
  readonly kind: NodeKind;
  readonly level: number;
  readonly lane: number;
  readonly blocked: boolean;
  readonly cycle: boolean;
}

interface GraphEdge {
  readonly from: string;
  readonly to: string;
  readonly waits: boolean;
  readonly cycle: boolean;
}

export interface Graph {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
  readonly levels: number;
}

export function symbolOf(kind: NodeKind): string {
  switch (kind) {
    case "create":
    case "replacement":
      return "+";
    case "update":
      return "~";
    case "destroy":
    case "deposed":
      return "-";
    case "read":
      return "<=";
    case "import":
      return "i";
    case "forget":
      return ".";
    default:
      return "";
  }
}

export function graphOf(rows: readonly Row[], plan: Plan, band: number): Graph {
  const mine = rows.filter((r) => r.band === band);
  const rowOf = new Map(mine.filter((r) => r.address).map((r) => [r.address, r]));
  const scope = (key: string): string => `${band}|${key}`;
  const cycle = new Set(plan.errors.flatMap((e) => e.cycle ?? []));
  const nodes: { key: string; row: string; kind: NodeKind; blocked: boolean; cycle: boolean }[] = [];
  const makes = new Map<string, string>();
  const known = new Set<string>();
  for (const s of plan.steps) {
    const row = rowOf.get(s.change.address);
    if (!row) continue;
    const key = scope(s.key);
    nodes.push({ key, row: row.key, kind: s.kind, blocked: Boolean(s.change.blocked), cycle: false });
    known.add(key);
    if (!["destroy", "deposed", "forget"].includes(s.kind)) makes.set(s.change.address, key);
  }
  const stepped = new Set(nodes.map((n) => n.row));
  for (const r of mine) {
    if (!r.configured || stepped.has(r.key)) continue;
    const key = scope(`n:${r.address}`);
    nodes.push({ key, row: r.key, kind: "still", blocked: false, cycle: cycle.has(r.address) });
    known.add(key);
    makes.set(r.address, key);
  }

  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  const add = (from: string, to: string, waits: boolean, inCycle: boolean): void => {
    const id = `${from} ${to}`;
    if (from === to || seen.has(id) || !known.has(from) || !known.has(to)) return;
    seen.add(id);
    edges.push({ from, to, waits, cycle: inCycle });
  };
  for (const s of plan.steps) for (const a of s.after) add(scope(a), scope(s.key), true, false);
  for (const r of mine) {
    const to = makes.get(r.address);
    if (!to || !r.configured) continue;
    for (const d of r.deps) {
      const from = makes.get(d);
      if (from) add(from, to, false, cycle.has(d) && cycle.has(r.address));
    }
  }

  const before = new Map<string, string[]>();
  for (const e of edges) before.set(e.to, [...(before.get(e.to) ?? []), e.from]);
  const level = new Map<string, number>();
  const visiting = new Set<string>();
  const depth = (key: string): number => {
    const done = level.get(key);
    if (done !== undefined) return done;
    if (visiting.has(key)) return -1;
    visiting.add(key);
    let lv = 0;
    for (const from of before.get(key) ?? []) lv = Math.max(lv, depth(from) + 1);
    visiting.delete(key);
    level.set(key, lv);
    return lv;
  };
  const lanes = new Map<number, number>();
  const placed = nodes.map((n) => {
    const lv = depth(n.key);
    const fed = before.has(n.key);
    const lane = fed ? (lanes.get(lv) ?? 0) : 0;
    if (fed) lanes.set(lv, lane + 1);
    return { ...n, level: lv, lane };
  });
  return { nodes: placed, edges, levels: Math.max(1, ...placed.map((n) => n.level + 1)) };
}

export function join(graphs: readonly Graph[]): Graph {
  return {
    nodes: graphs.flatMap((g) => g.nodes),
    edges: graphs.flatMap((g) => g.edges),
    levels: Math.max(1, ...graphs.map((g) => g.levels)),
  };
}
