import { SPACE, murmur3 } from "../hashing/hash.ts";

export const METHODS = ["modulo", "ring", "rendezvous", "jump", "slots"] as const;
export type Method = (typeof METHODS)[number];

export const SLOTS = 128;
export const POINT_SEED = 1683;

export interface Settings {
  readonly method: Method;
  readonly points: number;
  readonly limit: number;
  readonly large: string | null;
  readonly copies: number;
}

export interface Key {
  readonly name: string;
  readonly hash: number;
  readonly wide: bigint;
}

export interface Point {
  readonly at: number;
  readonly node: string;
}

export type StepKind = "copy" | "again" | "full";

export interface Step {
  readonly point: number;
  readonly node: string;
  readonly kind: StepKind;
}

export interface Score {
  readonly node: string;
  readonly score: number;
}

export interface Placement {
  readonly settings: Settings;
  readonly nodes: readonly string[];
  readonly ring: readonly Point[];
  readonly table: readonly string[];
  readonly capacity: ReadonlyMap<string, number>;
  readonly holders: readonly (readonly string[])[];
  readonly steps: readonly (readonly Step[])[];
}

export function createKey(name: string): Key {
  const hash = murmur3(name);
  return { name, hash, wide: (BigInt(hash) << 32n) | BigInt(murmur3(name, 1)) };
}

export function weightOf(node: string, large: string | null): number {
  return node === large ? 2 : 1;
}

export function modulo(hash: number, count: number): number {
  return hash % count;
}

export function buildRing(nodes: readonly string[], points: number, large: string | null = null, seed = POINT_SEED): Point[] {
  const ring: Point[] = [];
  for (const node of nodes) {
    const total = points * weightOf(node, large);
    for (let i = 0; i < total; i++) ring.push({ at: murmur3(`${node}#${i}`, seed), node });
  }
  return ring.sort((a, b) => a.at - b.at || (a.node < b.node ? -1 : 1));
}

export function findPoint(ring: readonly Point[], hash: number): number {
  let low = 0;
  let high = ring.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (ring[middle]!.at < hash) low = middle + 1;
    else high = middle;
  }
  return low === ring.length ? 0 : low;
}

export function walk(ring: readonly Point[], hash: number, copies: number, full?: (node: string) => boolean): Step[] {
  const steps: Step[] = [];
  const seen = new Set<string>();
  const start = findPoint(ring, hash);
  let found = 0;
  for (let i = 0; i < ring.length && found < copies; i++) {
    const point = (start + i) % ring.length;
    const node = ring[point]!.node;
    if (seen.has(node)) {
      steps.push({ point, node, kind: "again" });
      continue;
    }
    seen.add(node);
    if (full?.(node)) {
      steps.push({ point, node, kind: "full" });
      continue;
    }
    steps.push({ point, node, kind: "copy" });
    found++;
  }
  return steps;
}

export function scores(key: string, nodes: readonly string[], large: string | null = null): Score[] {
  return nodes
    .map((node) => {
      const unit = (murmur3(`${key}@${node}`) + 0.5) / SPACE;
      return { node, score: unit ** (1 / weightOf(node, large)) };
    })
    .sort((a, b) => b.score - a.score || (a.node < b.node ? -1 : 1));
}

export function jumps(key: bigint, count: number): number[] {
  const visited: number[] = [];
  let state = BigInt.asUintN(64, key);
  let bucket = -1n;
  let next = 0n;
  while (next < BigInt(count)) {
    bucket = next;
    visited.push(Number(bucket));
    state = BigInt.asUintN(64, state * 2862933555777941757n + 1n);
    next = BigInt(Math.trunc(Number(bucket + 1n) * (2 ** 31 / Number((state >> 33n) + 1n))));
  }
  visited.push(Number(next));
  return visited;
}

export function jump(key: bigint, count: number): number {
  const visited = jumps(key, count);
  return visited[visited.length - 2]!;
}

function slotShares(nodes: readonly string[], large: string | null): Map<string, number> {
  const total = nodes.reduce((n, node) => n + weightOf(node, large), 0);
  const exact = nodes.map((node) => ({ node, share: (SLOTS * weightOf(node, large)) / total }));
  const shares = new Map(exact.map((e) => [e.node, Math.floor(e.share)]));
  let left = SLOTS - [...shares.values()].reduce((a, b) => a + b, 0);
  for (const e of [...exact].sort((a, b) => (b.share % 1) - (a.share % 1) || (a.node < b.node ? -1 : 1))) {
    if (left-- <= 0) break;
    shares.set(e.node, shares.get(e.node)! + 1);
  }
  return shares;
}

export function firstTable(nodes: readonly string[], large: string | null = null): string[] {
  const shares = slotShares(nodes, large);
  return nodes.flatMap((node) => new Array<string>(shares.get(node)!).fill(node));
}

export function changeTable(table: readonly string[], nodes: readonly string[], large: string | null = null): string[] {
  const next = [...table];
  const shares = slotShares(nodes, large);
  const held = new Map(nodes.map((node) => [node, 0]));
  for (const node of table) if (held.has(node)) held.set(node, held.get(node)! + 1);
  const spare: number[] = [];
  next.forEach((node, slot) => {
    if (!held.has(node)) spare.push(slot);
  });
  for (const node of nodes) {
    let over = held.get(node)! - shares.get(node)!;
    if (over <= 0) continue;
    const own = next.flatMap((n, slot) => (n === node ? [slot] : []));
    for (; over > 0; over--) spare.push(own[own.length - over]!);
  }
  spare.sort((a, b) => a - b);
  const wanting = nodes.filter((node) => held.get(node)! < shares.get(node)!);
  for (const slot of spare) {
    const node = wanting.reduce((a, b) => (shares.get(b)! - held.get(b)! > shares.get(a)! - held.get(a)! ? b : a));
    next[slot] = node;
    held.set(node, held.get(node)! + 1);
  }
  return next;
}

export function capacities(nodes: readonly string[], keys: number, settings: Settings): Map<string, number> {
  const total = nodes.reduce((n, node) => n + weightOf(node, settings.large), 0);
  return new Map(
    nodes.map((node) => [node, settings.limit > 0 ? Math.ceil((settings.limit * keys * weightOf(node, settings.large)) / total) : Infinity]),
  );
}

export function place(keys: readonly Key[], nodes: readonly string[], settings: Settings, table: readonly string[] = []): Placement {
  const { method, large } = settings;
  const ring = method === "ring" ? buildRing(nodes, settings.points, large) : [];
  const limited = method === "ring" && settings.limit > 0;
  const capacity = limited ? capacities(nodes, keys.length, settings) : new Map<string, number>();
  const copies = Math.min(nodes.length, limited || (method !== "ring" && method !== "rendezvous") ? 1 : settings.copies);
  const load = new Map(nodes.map((node) => [node, 0]));
  const full = limited ? (node: string): boolean => load.get(node)! >= capacity.get(node)! : undefined;
  const steps: Step[][] = [];
  const holders = keys.map((key) => {
    if (method === "modulo") return [nodes[modulo(key.hash, nodes.length)]!];
    if (method === "jump") return [nodes[jump(key.wide, nodes.length)]!];
    if (method === "slots") return [table[key.hash % SLOTS]!];
    if (method === "rendezvous")
      return scores(key.name, nodes, large)
        .slice(0, copies)
        .map((s) => s.node);
    const path = walk(ring, key.hash, copies, full);
    steps.push(path);
    const found = path.filter((s) => s.kind === "copy").map((s) => s.node);
    for (const node of found) load.set(node, load.get(node)! + 1);
    return found;
  });
  return { settings, nodes, ring, table, capacity, holders, steps };
}

export function ringShare(ring: readonly Point[], node: string): number {
  let sum = 0;
  ring.forEach((p, i) => {
    if (p.node === node) sum += (p.at - ring[(i + ring.length - 1) % ring.length]!.at + SPACE) % SPACE;
  });
  return ring.every((p) => p.node === node) ? 1 : sum / SPACE;
}

export interface Segment {
  readonly from: number;
  readonly to: number;
  readonly was: string;
  readonly now: string;
}

export function segments(before: readonly Point[], after: readonly Point[]): Segment[] {
  const ends = [...new Set([...before, ...after].map((p) => p.at))].sort((a, b) => a - b);
  const out: { from: number; to: number; was: string; now: string }[] = [];
  let i = 0;
  let j = 0;
  let from = ends[ends.length - 1]! - SPACE;
  for (const to of ends) {
    while (i < before.length && before[i]!.at < to) i++;
    while (j < after.length && after[j]!.at < to) j++;
    const was = before[i === before.length ? 0 : i]!.node;
    const now = after[j === after.length ? 0 : j]!.node;
    const last = out[out.length - 1];
    if (last && last.was === was && last.now === now) last.to = to;
    else out.push({ from, to, was, now });
    from = to;
  }
  return out;
}
