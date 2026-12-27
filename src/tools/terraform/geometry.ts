import type { Graph } from "./graph.ts";
import type { Band } from "./scene.ts";
import type { Slot } from "./timeline.ts";

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface Column {
  readonly x: number;
  readonly w: number;
}

interface Frame extends Rect {
  readonly column: 0 | 1 | 2;
  readonly band: number;
}

export interface Layout {
  readonly narrow: boolean;
  readonly compact: boolean;
  readonly width: number;
  readonly height: number;
  readonly headH: number;
  readonly laneW: number;
  readonly columns: readonly [Column, Column, Column];
  readonly rowH: number;
  readonly rowY: readonly number[];
  readonly frames: readonly Frame[];
  readonly bandY: readonly number[];
  readonly step: number;
}

export const NARROW = 520;
const PAD = 4;

export function layout(width: number, view: number, bands: readonly Band[], graph: Graph): Layout {
  const narrow = width < NARROW;
  const headH = narrow ? 20 : 26;
  const laneW = narrow ? 60 : 92;
  const gap = narrow ? 12 : 26;
  const room = width - laneW - gap * 2;
  const shares = narrow ? [1 / 3, 1 / 3, 1 / 3] : [0.31, 0.36, 0.33];
  const w0 = room * (shares[0] ?? 0);
  const w1 = room * (shares[1] ?? 0);
  const w2 = room - w0 - w1;
  const columns: [Column, Column, Column] = [
    { x: laneW, w: w0 },
    { x: laneW + w0 + gap, w: w1 },
    { x: laneW + w0 + w1 + gap * 2, w: w2 },
  ];
  const named = bands.length > 1;
  const bandH = named ? (narrow ? 18 : 21) : 0;
  const apart = named ? 6 : 0;
  const count = bands.reduce((n, b) => n + b.rows, 0);
  const fixed = headH + bands.length * (bandH + PAD * 2) + apart * (bands.length - 1);
  const least = narrow ? 34 : 33;
  const most = narrow ? 44 : 57;
  const rowH = Math.max(least, Math.min(most, Math.floor((view - fixed - 1) / Math.max(1, count))));
  const rowY: number[] = [];
  const bandY: number[] = [];
  const frames: Frame[] = [];
  let y = headH;
  bands.forEach((b, i) => {
    if (i) y += apart;
    const top = y;
    bandY.push(y);
    y += bandH + PAD;
    for (let r = 0; r < b.rows; r++) {
      rowY.push(y);
      y += rowH;
    }
    y += PAD;
    for (const column of [0, 1] as const) frames.push({ column, band: i, ...columns[column], y: top, h: y - top });
  });
  frames.push({ column: 2, band: -1, ...columns[2], y: headH, h: y - headH });
  const inner = laneW - (narrow ? 20 : 28);
  const step = graph.levels > 1 ? Math.min(narrow ? 15 : 24, inner / (graph.levels - 1)) : 0;
  return { narrow, compact: !narrow && rowH < 45, width, height: Math.max(y + 1, 0), headH, laneW, columns, rowH, rowY, frames, bandY, step };
}

const COLUMN: Readonly<Record<Slot, 0 | 1 | 2>> = { config: 0, state: 1, real: 2, side: 2 };

export function plate(l: Layout, slot: Slot, y: number, beside: number): Rect {
  const c = l.columns[COLUMN[slot]];
  const inset = l.narrow ? 2 : 4;
  const x = c.x + inset;
  const w = c.w - inset * 2;
  const top = l.narrow ? y + 16 : y + (l.compact ? 2 : 3);
  const h = l.narrow ? l.rowH - 19 : l.rowH - (l.compact ? 4 : 6);
  if (slot === "real" && beside > 0) return { x, y: top, w: w * (1 - 0.44 * beside), h };
  if (slot === "side") {
    const shift = w * 0.59 * beside;
    return { x: x + shift, y: top, w: w - shift, h };
  }
  return { x, y: top, w, h };
}

export function nodeX(l: Layout, level: number): number {
  return (l.narrow ? 9 : 14) + level * l.step;
}

export function nodeY(l: Layout, y: number): number {
  return y + l.rowH / 2;
}

export function marksPitch(l: Layout, w: number, count: number): number {
  return Math.min(l.narrow ? 4 : 7, (w - (l.narrow ? 6 : 14)) / Math.max(1, count));
}
