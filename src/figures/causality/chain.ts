import type { Recording } from "../kit/tape/recorder.ts";
import { buildIndex, collectChain, findRoot, type Entry } from "./trace.ts";
import { collectOneHop, walkWithoutSeen, type Bug } from "./broken.ts";
import type { Node } from "./scenario.ts";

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

export function litOrder(view: ChainView, kept: readonly Node[], active: number | null): ReadonlyMap<number, number> {
  const steps = new Map<number, number>();
  if (active === null) return steps;
  const byId = new Map<string, Node>();
  for (const node of kept) if (!byId.has(node.entry.id)) byId.set(node.entry.id, node);

  let current = kept.find((node) => node.entry.seq === active);
  while (current && !steps.has(current.entry.seq)) {
    steps.set(current.entry.seq, steps.size);
    current = current.entry.causedBy === null || current.entry.seq === view.root ? undefined : byId.get(current.entry.causedBy);
  }
  for (const node of kept) {
    const { seq, causedBy } = node.entry;
    if (steps.has(seq) || !(view.members.has(seq) || view.missed.has(seq))) continue;
    const parent = causedBy === null ? undefined : byId.get(causedBy)?.entry.seq;
    steps.set(seq, (parent === undefined ? 0 : (steps.get(parent) ?? 0)) + 1);
  }
  return steps;
}
