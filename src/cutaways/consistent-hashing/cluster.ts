import { SPACE } from "../hashing/hash.ts";
import { changeTable, createKey, firstTable, place, weightOf, type Key, type Placement, type Settings } from "./placement.ts";

export const NAMES = ["A", "B", "C", "D", "E", "F", "G"] as const;
export const START = 5;
export const FEWEST = 2;
export const KEY_COUNT = 1200;

export interface Change {
  readonly type: "add" | "remove";
  readonly node: string;
}

export interface Move {
  readonly key: number;
  readonly from: string;
  readonly to: string;
}

export interface View {
  readonly change: Change | null;
  readonly before: Placement;
  readonly after: Placement;
  readonly moves: readonly Move[];
  readonly moved: ReadonlySet<number>;
  readonly between: number;
  readonly total: number;
}

function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / SPACE;
  };
}

export const KEYS: readonly Key[] = Array.from({ length: KEY_COUNT }, (_, i) => createKey(`user:${1001 + i}`));

export const REQUESTS: readonly number[] = (() => {
  const next = random(7);
  const order = KEYS.map((_, i) => ({ i, r: next() })).sort((a, b) => a.r - b.r);
  const counts = new Array<number>(KEYS.length).fill(0);
  order.forEach(({ i }, rank) => {
    counts[i] = Math.round(6000 / (rank + 1) ** 1.05);
  });
  return counts;
})();

export const RANGE = { from: 600, to: 616 } as const;

export const HOTTEST = REQUESTS.indexOf(Math.max(...REQUESTS));

export function forMethod(history: readonly Change[], settings: Settings): Change[] {
  if (settings.method !== "jump") return [...history];
  let count = START;
  return history.map((c) => {
    count += c.type === "add" ? 1 : -1;
    return { type: c.type, node: NAMES[c.type === "add" ? count - 1 : count]! };
  });
}

function apply(nodes: readonly string[], change: Change): string[] {
  return change.type === "add" ? [...nodes, change.node] : nodes.filter((n) => n !== change.node);
}

export function nodesAfter(history: readonly Change[]): string[] {
  return history.reduce<string[]>(apply, NAMES.slice(0, START));
}

function placements(keys: readonly Key[], history: readonly Change[], settings: Settings): [Placement, Placement] {
  let nodes: string[] = NAMES.slice(0, START);
  const slots = settings.method === "slots";
  let table = slots ? firstTable(nodes, settings.large) : [];
  let before = { nodes, table };
  for (const change of history) {
    before = { nodes, table };
    nodes = apply(nodes, change);
    if (slots) table = changeTable(table, nodes, settings.large);
  }
  const after = place(keys, nodes, settings, table);
  return [history.length ? place(keys, before.nodes, settings, before.table) : after, after];
}

export function movesBetween(before: Placement, after: Placement): Move[] {
  const moves: Move[] = [];
  after.holders.forEach((now, key) => {
    const was = before.holders[key]!;
    const gained = now.filter((n) => !was.includes(n));
    const lost = was.filter((n) => !now.includes(n));
    gained.forEach((to, i) => moves.push({ key, from: lost[i] ?? was[0]!, to }));
  });
  return moves;
}

export function createView(history: readonly Change[], settings: Settings, keys: readonly Key[] = KEYS): View {
  const [before, after] = placements(keys, history, settings);
  const change = history[history.length - 1] ?? null;
  const moves = change ? movesBetween(before, after) : [];
  return {
    change,
    before,
    after,
    moves,
    moved: new Set(moves.map((m) => m.key)),
    between: moves.filter((m) => m.from !== change?.node && m.to !== change?.node).length,
    total: after.holders.reduce((n, h) => n + h.length, 0),
  };
}

export function loads(placement: Placement, amounts?: readonly number[]): Map<string, number> {
  const out = new Map(placement.nodes.map((n) => [n, 0]));
  placement.holders.forEach((holders, key) => {
    for (const node of amounts ? holders.slice(0, 1) : holders) out.set(node, out.get(node)! + (amounts?.[key] ?? 1));
  });
  return out;
}

export function evenShare(placement: Placement, node: string, total: number): number {
  const { large } = placement.settings;
  const weights = placement.nodes.reduce((n, x) => n + weightOf(x, large), 0);
  return (total * weightOf(node, large)) / weights;
}

export function busiest(placement: Placement, amounts?: readonly number[]): { node: string; ratio: number } {
  const load = loads(placement, amounts);
  const total = [...load.values()].reduce((a, b) => a + b, 0);
  let best = { node: placement.nodes[0]!, ratio: 0 };
  for (const [node, n] of load) {
    const ratio = n / evenShare(placement, node, total);
    if (ratio > best.ratio) best = { node, ratio };
  }
  return best;
}

export function transfers(view: View): Map<string, number> {
  const out = new Map<string, number>();
  const bump = (from: string, to: string): void => {
    const id = from + to;
    out.set(id, (out.get(id) ?? 0) + 1);
  };
  for (const m of view.moves) bump(m.from, m.to);
  view.after.holders.forEach((now, key) => {
    const was = view.before.holders[key]!;
    for (const node of now) if (was.includes(node)) bump(node, node);
  });
  return out;
}

export interface Flow {
  readonly kept: number;
  readonly arrived: number;
  readonly left: number;
}

export function flows(view: View, amounts?: readonly number[]): Map<string, Flow> {
  const out = new Map<string, { kept: number; arrived: number; left: number }>(NAMES.map((n) => [n, { kept: 0, arrived: 0, left: 0 }]));
  view.after.holders.forEach((holders, key) => {
    const was = amounts ? view.before.holders[key]!.slice(0, 1) : view.before.holders[key]!;
    const now = amounts ? holders.slice(0, 1) : holders;
    const n = amounts?.[key] ?? 1;
    for (const node of now) out.get(node)![was.includes(node) ? "kept" : "arrived"] += n;
    for (const node of was) if (!now.includes(node)) out.get(node)!.left += n;
  });
  return out;
}
