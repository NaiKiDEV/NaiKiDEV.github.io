import type { Recording } from "../kit/tape/recorder.ts";
import { ROOT, type Program } from "./program.ts";
import { keys, type Cause, type Ended } from "./scenario.ts";

export interface Placed {
  readonly id: string;
  readonly parent: string | null;
  readonly depth: number;
  readonly slot: number;
}

export interface Shape {
  readonly nodes: readonly Placed[];
  readonly slots: number;
  readonly depth: number;
}

export interface NodeView extends Placed {
  readonly born: boolean;
  readonly bornAt: number | null;
  readonly live: boolean;
  readonly cause: Cause | null;
  readonly endedAt: number | null;
  readonly hop: number;
  readonly deadline: number | null;
  readonly timer: boolean;
  readonly edge: boolean;
  readonly dropped: boolean;
  readonly listeners: number;
  readonly tags: readonly string[];
}

export function shape(program: Program): Shape {
  const children = new Map<string, string[]>();
  for (const node of program.nodes) children.set(node.parent, [...(children.get(node.parent) ?? []), node.id]);
  const placed: Placed[] = [];
  let leaves = 0;
  let deepest = 0;

  const visit = (id: string, parent: string | null, depth: number): number => {
    deepest = Math.max(deepest, depth);
    const index = placed.length;
    placed.push({ id, parent, depth, slot: 0 });
    const kids = children.get(id) ?? [];
    const slots = kids.map((kid) => visit(kid, id, depth + 1));
    const slot = slots.length === 0 ? (leaves += 1) - 0.5 : (slots[0] + slots[slots.length - 1]) / 2;
    placed[index] = { id, parent, depth, slot };
    return slot;
  };

  visit(ROOT, null, 0);
  return { nodes: placed, slots: Math.max(1, leaves), depth: deepest };
}

export function skewAt(recording: Recording, t: number): number {
  let skew = 0;
  for (const change of recording.changes) if (change.key === keys.skew && change.at <= t) skew = change.value as number;
  return skew;
}

export function viewAt(tree: Shape, recording: Recording, count: number): NodeView[] {
  const values = new Map<string, unknown>();
  for (const change of recording.changes.slice(0, count)) values.set(change.key, change.value);
  const tags = new Map(recording.spans.map((span) => [span.lane, span.tags] as const));
  const out = new Map<string, NodeView>();

  for (const node of tree.nodes) {
    const isRoot = node.id === ROOT;
    const reading = values.get(keys.born(node.id)) as number | undefined;
    const born = isRoot || reading !== undefined;
    const ended = (values.get(keys.ended(node.id)) as Ended | undefined) ?? null;
    const parent = node.parent === null ? undefined : out.get(node.parent);
    const chained = ended !== null && ended.cause !== "done" && parent?.endedAt === ended.at;

    out.set(node.id, {
      ...node,
      born,
      bornAt: reading ?? null,
      live: born && ended === null,
      cause: ended?.cause ?? null,
      endedAt: ended?.at ?? null,
      hop: chained && parent ? parent.hop + 1 : 0,
      deadline: (values.get(keys.deadline(node.id)) as number | undefined) ?? null,
      timer: Boolean(values.get(keys.timer(node.id))),
      edge: Boolean(values.get(keys.edge(node.id))),
      dropped: Boolean(values.get(keys.dropped(node.id))),
      listeners: tree.nodes.filter((other) => other.parent === node.id && values.get(keys.edge(other.id))).length,
      tags: tags.get(node.id) ?? [],
    });
  }

  return [...out.values()];
}

export function deadlineOwner(nodes: readonly NodeView[], node: NodeView): string | null {
  if (node.deadline === null) return null;
  let owner = node;
  for (;;) {
    const parent = nodes.find((other) => other.id === owner.parent);
    if (!parent || parent.deadline !== node.deadline) return owner.id;
    owner = parent;
  }
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

export function countdown(ms: number): string {
  const sign = ms < 0 ? "-" : "";
  const size = Math.abs(ms);
  if (size >= DAY) return `${sign}${Math.round(size / DAY)}d`;
  if (size >= MINUTE) return `${sign}${Math.round(size / MINUTE)}m`;
  return `${sign}${(size / SECOND).toFixed(1)}s`;
}
