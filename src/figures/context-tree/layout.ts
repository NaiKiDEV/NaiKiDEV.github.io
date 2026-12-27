import type { Shape } from "./view.ts";

export const HOP = 170;

export type Size = "wide" | "narrow" | "docked" | "small";

export interface TreeMeasures {
  readonly card: number;
  readonly gap: number;
  readonly most: number;
  readonly space: number;
  readonly levels: number;
}

export const TREE: Readonly<Record<Size, TreeMeasures>> = {
  wide: { card: 36, gap: 28, most: 128, space: 14, levels: 4 },
  narrow: { card: 36, gap: 26, most: 96, space: 5, levels: 4 },
  docked: { card: 33, gap: 19, most: 104, space: 8, levels: 3 },
  small: { card: 32, gap: 15, most: 104, space: 10, levels: 3 },
};

export interface LaneMeasures {
  readonly left: number;
  readonly start: number;
  readonly pitch: number;
  readonly bar: number;
  readonly indent: number;
  readonly lanes: number;
}

export const LANE: Readonly<Record<Size, LaneMeasures>> = {
  wide: { left: 78, start: 20, pitch: 20, bar: 14, indent: 8, lanes: 6 },
  narrow: { left: 66, start: 20, pitch: 19, bar: 14, indent: 6, lanes: 6 },
  docked: { left: 66, start: 24, pitch: 21, bar: 14, indent: 7, lanes: 4 },
  small: { left: 66, start: 15, pitch: 14.5, bar: 12.5, indent: 7, lanes: 4 },
};

export const RULER_SPACE = 28;

export const treeHeight = (size: Size) => TREE[size].levels * TREE[size].card + (TREE[size].levels - 1) * TREE[size].gap + 6;

export const laneHeight = (size: Size) => Math.ceil(LANE[size].start + LANE[size].lanes * LANE[size].pitch + RULER_SPACE);

export interface CardBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Wire {
  readonly path: string;
  readonly plug: { readonly x: number; readonly y: number };
}

export interface TreeLayout {
  readonly cards: ReadonlyMap<string, CardBox>;
  readonly wires: ReadonlyMap<string, Wire>;
}

const PLUG_GAP = 18;

export function layoutTree(tree: Shape, width: number, size: Size): TreeLayout {
  const m = TREE[size];
  const depth = Math.max(1, tree.depth);
  const spare = (m.levels - 1 - depth) * (m.card + m.gap);
  const level = m.card + m.gap + Math.min(spare / depth, m.gap);
  const top = 3 + Math.max(0, (treeHeight(size) - 6 - (depth * level + m.card)) / 2);
  const slot = width / tree.slots;
  const cards = new Map<string, CardBox>();
  const wires = new Map<string, Wire>();

  for (const node of tree.nodes) {
    const w = node.parent === null ? Math.min(118, width - 4) : Math.min(m.most, slot - m.space);
    cards.set(node.id, { x: node.slot * slot, y: top + node.depth * level, width: w, height: m.card });
  }

  for (const node of tree.nodes) {
    const from = node.parent === null ? undefined : cards.get(node.parent);
    const to = cards.get(node.id);
    if (!from || !to) continue;
    const siblings = tree.nodes.filter((other) => other.parent === node.parent).sort((a, b) => a.slot - b.slot);
    const index = siblings.findIndex((other) => other.id === node.id);
    const gap = Math.min(PLUG_GAP, (from.width - 16) / siblings.length);
    const x = from.x + (index - (siblings.length - 1) / 2) * gap;
    const y = from.y + from.height;
    const middle = (y + to.y) / 2;
    wires.set(node.id, { path: `M${x} ${y}C${x} ${middle + 2} ${to.x} ${middle - 2} ${to.x} ${to.y}`, plug: { x, y } });
  }

  return { cards, wires };
}
