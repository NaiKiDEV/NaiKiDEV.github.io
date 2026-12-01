import type { Recording } from "../kit/tape/recorder.ts";
import { buildIndex, collectChain, findRoot, type Entry } from "./trace.ts";
import { collectOneHop, walkWithoutSeen, type Bug } from "./broken.ts";
import type { Node } from "./scenario.ts";

export interface Placed {
  readonly node: Node;
  readonly x: number;
  readonly row: number;
  readonly parent: number | null;
  readonly room: number;
}

export interface GraphLayout {
  readonly placed: ReadonlyMap<number, Placed>;
  readonly rows: number;
}

export interface ChainView {
  readonly members: ReadonlySet<number>;
  readonly missed: ReadonlySet<number>;
  readonly root: number | null;
  readonly stuck: number | null;
}

export const WALK_LIMIT = 500;
export const EMPTY_VIEW: ChainView = { members: new Set(), missed: new Set(), root: null, stuck: null };

export function lastValue<T>(recording: Recording, key: string): T | undefined {
  for (let i = recording.changes.length - 1; i >= 0; i -= 1) {
    if (recording.changes[i].key === key) return recording.changes[i].value as T;
  }
  return undefined;
}

export function place(history: readonly Node[], width: number, duration: number, gap: number): GraphLayout {
  const latest = new Map<string, number>();
  const rows = new Map<number, number>();
  const lastX = new Map<number, number>();
  const draft: { node: Node; x: number; row: number; parent: number | null }[] = [];

  for (const node of history) {
    const { entry } = node;
    const parent = entry.causedBy === null ? null : (latest.get(entry.causedBy) ?? null);
    const row = parent === null ? 0 : (rows.get(parent) ?? 0) + 1;
    const x = Math.max((entry.at / duration) * width, (lastX.get(row) ?? Number.NEGATIVE_INFINITY) + gap);
    rows.set(entry.seq, row);
    lastX.set(row, x);
    latest.set(entry.id, entry.seq);
    draft.push({ node, x, row, parent });
  }

  const nextInRow = new Map<number, number>();
  const placed = new Map<number, Placed>();
  for (let i = draft.length - 1; i >= 0; i -= 1) {
    const item = draft[i];
    const room = (nextInRow.get(item.row) ?? width + gap) - item.x;
    nextInRow.set(item.row, item.x);
    placed.set(item.node.entry.seq, { ...item, room });
  }

  return { placed, rows: Math.max(1, ...[...rows.values()].map((row) => row + 1)) };
}

const seqs = (entries: readonly Entry[]) => new Set(entries.map((entry) => entry.seq));

export function chainView(bug: Bug | null, kept: readonly Node[], active: number | null): ChainView {
  const target = kept.find((node) => node.entry.seq === active)?.entry;
  if (!target) return EMPTY_VIEW;
  const index = buildIndex(kept.map((node) => node.entry));
  const full = seqs(collectChain(index, target.id));
  const root = index.byId.get(findRoot(index, target.id))?.seq ?? null;

  if (bug === "one-hop") {
    const members = seqs(collectOneHop(index, target.id)).add(target.seq);
    return { members, missed: new Set([...full].filter((seq) => !members.has(seq))), root: target.seq, stuck: null };
  }
  if (bug === "loop") {
    const walk = walkWithoutSeen(index, target.id, WALK_LIMIT);
    return { members: seqs(walk.chain).add(target.seq), missed: new Set(), root, stuck: walk.stuck ? walk.steps : null };
  }
  return { members: full.add(target.seq), missed: new Set(), root, stuck: null };
}

export function defaultPin(bug: Bug | null, history: readonly Node[], capacity: number): number | null {
  if (bug === "one-hop") {
    const survivor = history.find((node) => node.via === "root" && node.entry.seq >= history.length - capacity);
    return survivor?.entry.seq ?? null;
  }
  if (bug !== "loop") return null;
  const seen = new Set<string>();
  for (const node of history) {
    if (seen.has(node.entry.id)) return history.find((other) => other.entry.id === node.entry.id)?.entry.seq ?? null;
    seen.add(node.entry.id);
  }
  return null;
}
