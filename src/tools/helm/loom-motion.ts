import { diffLines } from "./diff.ts";
import type { Loom } from "./loom-layout.ts";
import type { Sheet } from "./origins.ts";

export interface Travel {
  readonly entry: number;
  readonly start: number;
}

export interface Ghost {
  readonly line: number;
  readonly row: number;
  readonly tpl: number;
  readonly start: number;
}

export interface Motion {
  readonly tplFrom: readonly number[];
  readonly outFrom: readonly number[];
  readonly shift: readonly number[];
  readonly ghosts: readonly Ghost[];
  readonly bands: ReadonlyMap<number, number>;
  readonly travels: readonly Travel[];
  readonly layout: number;
  readonly end: number;
}

export type Play = "write" | "helpers" | "chart";

export const TRAVEL = 620;
export const GLIDE = 440;
export const UNFOLD = 260;
export const STILL: Motion = { tplFrom: [], outFrom: [], shift: [], ghosts: [], bands: new Map(), travels: [], layout: 0, end: 0 };

function lead(text: string): number {
  return text.length - text.trimStart().length;
}

export function changeMotion(before: Sheet, a: Loom, next: Sheet, b: Loom, spaces: boolean): Motion {
  const key = (text: string): string => (spaces ? text.trim() : text);
  const tplFrom = b.tplRow.map(() => -1);
  for (const e of diffLines(before.template.map((l) => l.text), next.template.map((l) => l.text))) {
    if (e.kind === "same") tplFrom[e.b] = a.tplRow[e.a] ?? -1;
  }
  if (before.template.length === next.template.length) tplFrom.forEach((r, i) => (tplFrom[i] = r < 0 ? (a.tplRow[i] ?? -1) : r));
  const old = new Map(before.entries.map((e) => [e.id, e.text]));
  const changed = next.entries.flatMap((e, i) => (e.path && old.get(e.id) !== e.text ? [i] : []));
  const travels = changed.length > 8 ? [] : changed.map((entry, i) => ({ entry, start: i * 90 }));
  const layout = travels.length ? TRAVEL * 0.62 + (travels.length - 1) * 90 : 0;
  const outFrom = b.outRow.map(() => -1);
  const shift = b.outRow.map(() => 0);
  const ghosts: Ghost[] = [];
  const top = next.stop ? (b.tplRow[next.stop - 1] ?? 0) : 0;
  for (const e of diffLines(before.lines.map((l) => key(l.text)), next.lines.map((l) => key(l.text)))) {
    if (e.kind === "same") {
      outFrom[e.b] = a.outRow[e.a] ?? -1;
      shift[e.b] = lead(before.lines[e.a]?.text ?? "") - lead(next.lines[e.b]?.text ?? "");
    } else if (e.kind === "del") {
      const row = a.outRow[e.a] ?? 0;
      const wait = next.stop ? 160 + Math.min(500, Math.max(0, row - top) * 26) : 0;
      ghosts.push({ line: e.a, row, tpl: before.lines[e.a]?.tpl ?? 0, start: layout + wait });
    }
  }
  const end = Math.max(layout + GLIDE, ...ghosts.map((g) => g.start + GLIDE), ...travels.map((t) => t.start + TRAVEL + 300));
  return { tplFrom, outFrom, shift, ghosts, bands: new Map(), travels, layout, end };
}

export function playMotion(sheet: Sheet, loom: Loom, play: Play, firstRow: number, rows: number): Motion {
  const bands = new Map<number, number>();
  const travels: Travel[] = [];
  const shown = (row: number): boolean => row >= firstRow && row < firstRow + rows;
  const bandOf = new Map(loom.bands.filter((b) => b.tpl && !b.again).map((b) => [b.tpl, loom.bands.indexOf(b)]));
  if (play === "write") {
    let n = 0;
    loom.bands.forEach((b, i) => {
      if (shown(b.row)) bands.set(i, 420 + n++ * 42);
    });
    sheet.entries.forEach((e, entry) => {
      const start = bands.get(bandOf.get(e.lines[0] ?? 0) ?? -1);
      if (start !== undefined) travels.push({ entry, start: Math.max(0, start - TRAVEL * 0.6) });
    });
  } else {
    const chosen = sheet.entries.flatMap((e, i) => ((play === "helpers" ? e.id.startsWith("helper:") : e.id.startsWith("Chart.")) ? [i] : []));
    chosen.forEach((entry, i) => {
      const start = i * 340;
      travels.push({ entry, start });
      if (play !== "helpers") return;
      for (const l of sheet.entries[entry]?.lines ?? []) bands.set(bandOf.get(l) ?? -1, start + TRAVEL * 0.6);
    });
  }
  const end = Math.max(0, ...[...bands.values()].map((v) => v + UNFOLD), ...travels.map((t) => t.start + TRAVEL + 300));
  return { ...STILL, bands, travels, end };
}
