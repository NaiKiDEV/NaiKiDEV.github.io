import type { Board } from "./board.ts";

export interface Columns {
  readonly keyW: number;
  readonly x: readonly number[];
  readonly w: readonly number[];
  readonly mergedX: number;
  readonly mergedW: number;
}

export const STEP = 11;
const MARK = 26;
const HEADING = 6.2;

export function columnsOf(board: Board, width: number, cw: number, narrow: boolean): Columns {
  const n = board.columns.length;
  const labels = Math.max(40, ...board.rows.map((r) => r.depth * STEP + r.label.length * cw));
  if (narrow) {
    const keyW = Math.min(labels + 8, width * 0.4);
    const x = board.columns.map((_, i) => keyW + i * MARK);
    const mergedX = keyW + n * MARK + 8;
    return { keyW, x, w: x.map(() => MARK), mergedX, mergedW: width - mergedX };
  }
  const keyW = Math.min(labels + 14, 176);
  const gap = 18;
  const room = width - keyW - gap * n;
  const longest = (texts: readonly (string | null | undefined)[]): number => Math.max(...texts.map((t) => t?.length ?? 0)) * cw + 18;
  const columns = [
    ...board.columns.map((c, i) => ({ least: Math.max(98, c.label.length * HEADING + 20), most: longest(["", ...board.rows.map((r) => r.cells[i]?.text)]) })),
    { least: 110, most: longest(["", ...board.rows.map((r) => r.merged)]) },
  ].map(({ least, most }) => ({ least, most: Math.max(least, Math.min(222, most)) }));
  const least = columns.reduce((sum, c) => sum + c.least, 0);
  const squeeze = Math.min(1, room / least);
  const last = columns[n] ?? { least: 0, most: 0 };
  const mergedExtra = Math.max(0, Math.min(last.most - last.least, room - least));
  const extra = columns.slice(0, n).reduce((sum, c) => sum + c.most - c.least, 0);
  const share = extra > 0 ? Math.max(0, Math.min(1, (room - least - mergedExtra) / extra)) : 0;
  const widths = columns.map((c, i) => (c.least + (i === n ? mergedExtra : (c.most - c.least) * share)) * squeeze);
  const slack = Math.max(0, room - widths.reduce((sum, w) => sum + w, 0)) / Math.max(1, n);
  const merged = widths[n] ?? 0;
  const want = widths.slice(0, n);
  const x: number[] = [];
  let at = keyW;
  want.forEach((w) => {
    x.push(at);
    at += w + gap + slack;
  });
  return { keyW, x, w: want, mergedX: width - merged, mergedW: merged };
}

export interface BoardEvent {
  readonly kind: "value" | "list" | "null";
  readonly row: number;
  readonly group: number;
  readonly column: number;
  readonly start: number;
  readonly length: number;
}

const LENGTH = { value: 560, list: 760, null: 640 } as const;

export function eventsOf(before: Board, next: Board): BoardEvent[] {
  const old = new Map(before.rows.map((r) => [r.path, r]));
  const id = (b: Board, i: number): string => b.columns[i]?.id ?? "";
  const found: { kind: BoardEvent["kind"]; row: number; group: number; column: number }[] = [];
  const grouped = new Set<number>();
  next.groups.forEach((g, i) => {
    const was = before.groups.find((x) => x.path === g.path);
    const same = was !== undefined && id(before, was.winner) === id(next, g.winner) && (was.merged?.to ?? -1) - was.from === (g.merged?.to ?? -1) - g.from;
    if (same) return;
    for (let r = g.from - 1; r <= g.to; r++) grouped.add(r);
    found.push({ kind: "list", row: g.from, group: i, column: Math.max(0, g.winner) });
  });
  next.rows.forEach((r, i) => {
    if (grouped.has(i)) return;
    const was = old.get(r.path);
    if (r.removed) {
      if (!was?.removed) found.push({ kind: "null", row: i, group: -1, column: Math.max(0, r.cells.findIndex((c) => c?.fate === "removes")) });
      return;
    }
    if (r.merged === null || r.winner < 0) return;
    if (was && was.merged === r.merged && id(before, was.winner) === id(next, r.winner)) return;
    found.push({ kind: "value", row: i, group: -1, column: r.winner });
  });
  const order = { value: 0, list: 1, null: 2 } as const;
  found.sort((a, b) => a.column - b.column || order[a.kind] - order[b.kind] || a.row - b.row);
  const changed = before.columns.length !== next.columns.length || before.columns.some((c, i) => c.id !== next.columns[i]?.id);
  let at = changed ? 280 : 0;
  const out: BoardEvent[] = [];
  for (let i = 0; i < found.length; ) {
    let end = i;
    while (end < found.length && found[end]?.column === found[i]?.column && found[end]?.kind === found[i]?.kind) end++;
    const kind = (found[i] as (typeof found)[number]).kind;
    const step = Math.min(kind === "value" ? 130 : 200, 900 / (end - i));
    for (let k = i; k < end; k++) out.push({ ...(found[k] as (typeof found)[number]), start: at + (k - i) * step, length: LENGTH[kind] });
    at += (end - i - 1) * step + LENGTH[kind] * 0.8;
    i = end;
  }
  return out;
}
