import { OWNER, ROWS, type Column, type Row, type StoreName } from "./log.ts";

export interface Layout {
  readonly width: number;
  readonly height: number;
  readonly narrow: boolean;
  readonly compact: boolean;
  readonly busX: number;
  readonly nameX: number;
  readonly readsX: number;
  readonly readsDy: number;
  readonly nameDy: number;
  readonly compareDy: number;
  readonly boxW: number;
  readonly boxH: number;
  readonly beforeX: number;
  readonly signX: number;
  readonly nowX: number;
  readonly historyX: number;
  readonly pitch: number;
  readonly slots: number;
  readonly rowH: number;
  readonly storeW: number;
  readonly rows: Readonly<Record<Row, number>>;
  readonly stores: Readonly<Record<StoreName, number>>;
}

export interface Pulse {
  readonly row: Row;
  readonly foreign: boolean;
  readonly from: number;
  readonly to: number;
  readonly y0: number;
  readonly y1: number;
}

export interface Plan {
  readonly commit: number;
  readonly pulses: readonly Pulse[];
  readonly at: Readonly<Record<Row, number>>;
  readonly end: number;
}

export const WIDE = { main: 608, compact: 614 };
export const HEADER = 17;
export const SIGN_AFTER = 110;
export const CELL_AFTER = 190;

const NARROW = 520;
const COMMIT = 130;
const LEAVE = 170;
const STAGGER = 70;
const SPEED = 0.95;
const GROUP_GAP = 6;

const heightOf = (narrow: boolean, compact: boolean): number => {
  if (narrow) return compact ? 34 : 46;
  return compact ? 23 : 38;
};

export function layoutFor(width: number, compact: boolean): Layout {
  const narrow = width < NARROW;
  const rowH = heightOf(narrow, compact);
  const boxW = narrow ? 76 : compact ? 82 : 84;
  const gap = narrow ? 20 : compact ? 22 : 24;
  const beforeX = narrow ? 18 : compact ? 224 : 176;
  const nowX = beforeX + boxW + gap;
  const historyX = nowX + boxW + (narrow ? 6 : 8);
  const totalW = narrow ? 0 : 44;
  const slots = narrow ? 4 : compact ? 5 : 6;
  const top = (k: number, group: number) => HEADER + k * rowH + group * GROUP_GAP;
  const twoLines = narrow || !compact;
  return {
    width,
    height: top(6, 1),
    narrow,
    compact,
    busX: 8.5,
    nameX: 22,
    nameDy: twoLines ? (compact && narrow ? 13 : 15) : rowH / 2 + 4,
    readsX: twoLines && !narrow ? 22 : 66,
    readsDy: twoLines && !narrow ? 30 : narrow ? (compact ? 13 : 15) : rowH / 2 + 4,
    compareDy: narrow ? (compact ? 26 : 33) : rowH / 2,
    boxW,
    boxH: compact ? (narrow ? 16 : 18) : 21,
    beforeX,
    signX: beforeX + boxW + gap / 2,
    nowX,
    historyX,
    pitch: (width - totalW - historyX) / slots,
    slots,
    rowH,
    storeW: narrow ? 236 : compact ? beforeX - 3 : beforeX - 8,
    stores: { counter: top(0, 0), profile: top(4, 1) },
    rows: { count: top(1, 0), pair: top(2, 0), whole: top(3, 0), name: top(5, 1) },
  };
}

export const branchY = (layout: Layout, row: Row): number =>
  Math.floor(layout.rows[row] + (layout.narrow ? layout.nameDy - 4 : layout.rowH / 2)) + 0.5;

export function storeBox(layout: Layout, name: StoreName): { readonly y: number; readonly height: number } {
  const top = layout.stores[name];
  return layout.narrow ? { y: top + layout.nameDy - 13, height: 18 } : { y: top + 2, height: layout.rowH - 5 };
}

export function edgeToward(layout: Layout, name: StoreName, y: number): number {
  const box = storeBox(layout, name);
  return y < box.y ? box.y : box.y + box.height;
}

export function planFor(column: Column, layout: Layout): Plan {
  const at: Record<Row, number> = { count: 0, pair: 0, whole: 0, name: 0 };
  if (!column.patch) return { commit: 0, pulses: [], at, end: 0 };
  const store = column.patch.store;
  const woken = ROWS.filter((row) => column.cells[row].wakes > 0).sort((a, b) => column.cells[a].order - column.cells[b].order);
  const pulses = woken.map((row, k): Pulse => {
    const y1 = branchY(layout, row);
    const y0 = edgeToward(layout, store, y1);
    const from = LEAVE + k * STAGGER;
    const to = from + (Math.abs(y1 - y0) + layout.nameX - layout.busX) / SPEED;
    at[row] = to;
    return { row, foreign: OWNER[row] !== store, from, to, y0, y1 };
  });
  const last = pulses.reduce((most, pulse) => Math.max(most, pulse.to), COMMIT);
  return { commit: COMMIT, pulses, at, end: last + CELL_AFTER + 160 };
}
