import type { Sheet } from "./origins.ts";

export interface Band {
  readonly tpl: number;
  readonly again: boolean;
  readonly row: number;
  readonly from: number;
  readonly to: number;
}

export interface Loom {
  readonly bands: readonly Band[];
  readonly rows: number;
  readonly tplRow: readonly number[];
  readonly outRow: readonly number[];
}

export function bandsOf(sheet: Sheet): Loom {
  const bands: Band[] = [];
  const tplRow = sheet.template.map(() => 0);
  const outRow = sheet.lines.map(() => 0);
  let row = 0;
  let next = 1;
  const push = (tpl: number, again: boolean, from: number, to: number): void => {
    bands.push({ tpl, again, row, from, to });
    if (tpl && !again) tplRow[tpl - 1] = row;
    for (let i = from; i < to; i++) outRow[i] = row + i - from;
    row += Math.max(1, to - from);
  };
  let i = 0;
  while (i < sheet.lines.length) {
    const line = sheet.lines[i];
    if (!line) break;
    let end = i + 1;
    while (end < sheet.lines.length && sheet.lines[end]?.tpl === line.tpl && sheet.lines[end]?.span === line.span && (line.tpl > 0 || line.span < 0)) end++;
    if (line.tpl === 0) push(0, false, i, end);
    else {
      while (next < line.tpl) push(next++, false, i, i);
      const again = line.tpl < next;
      push(line.tpl, again, i, end);
      if (!again) next = line.tpl + 1;
    }
    i = end;
  }
  while (next <= sheet.template.length) push(next++, false, sheet.lines.length, sheet.lines.length);
  return { bands, rows: row, tplRow, outRow };
}

export interface Note {
  readonly entry: number;
  readonly row: number;
}

export function notesOf(sheet: Sheet, loom: Loom): Note[] {
  const out: Note[] = [];
  let free = 0;
  const order = sheet.entries.map((e, entry) => ({ entry, want: loom.tplRow[(e.lines[0] ?? 1) - 1] ?? 0 })).sort((a, b) => a.want - b.want || a.entry - b.entry);
  for (const { entry, want } of order) {
    const row = Math.max(free, want);
    out.push({ entry, row });
    free = row + 1;
  }
  return out;
}
