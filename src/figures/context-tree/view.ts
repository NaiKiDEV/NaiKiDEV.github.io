import { valueAt, type Frame, type Recording } from "../kit/tape/index.ts";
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
  readonly live: boolean;
  readonly cause: Cause | null;
  readonly hop: number;
  readonly remaining: number | null;
  readonly fraction: number;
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

export function view(tree: Shape, frame: Frame, recording: Recording): NodeView[] {
  const skew = valueAt<number>(frame, keys.skew) ?? 0;
  const out = new Map<string, NodeView>();
  const tags = new Map(recording.spans.map((span) => [span.lane, span.tags] as const));

  for (const node of tree.nodes) {
    const isRoot = node.id === ROOT;
    const reading = valueAt<number>(frame, keys.born(node.id));
    const born = isRoot || reading !== undefined;
    const ended = valueAt<Ended>(frame, keys.ended(node.id)) ?? null;
    const deadline = valueAt<number | undefined>(frame, keys.deadline(node.id));
    const live = born && ended === null;
    const parent = node.parent === null ? undefined : out.get(node.parent);
    const parentEnded = parent ? valueAt<Ended>(frame, keys.ended(parent.id)) : undefined;
    const chained = ended !== null && ended.cause !== "done" && parentEnded?.at === ended.at;
    const remaining = live && deadline !== undefined ? deadline - (frame.t + skew) : null;
    const total = deadline !== undefined && reading !== undefined ? deadline - reading : 0;

    out.set(node.id, {
      ...node,
      born,
      live,
      cause: ended?.cause ?? null,
      hop: chained && parent ? parent.hop + 1 : 0,
      remaining,
      fraction: remaining === null || total <= 0 ? 0 : Math.max(0, Math.min(1, remaining / total)),
      timer: Boolean(valueAt<boolean>(frame, keys.timer(node.id))),
      edge: Boolean(valueAt<boolean>(frame, keys.edge(node.id))),
      dropped: Boolean(valueAt<boolean>(frame, keys.dropped(node.id))),
      listeners: tree.nodes.filter((other) => other.parent === node.id && valueAt<boolean>(frame, keys.edge(other.id))).length,
      tags: tags.get(node.id) ?? [],
    });
  }

  return [...out.values()];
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
