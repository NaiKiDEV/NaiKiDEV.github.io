import type { CellTone } from "../kit/types";
import { Ink } from "../kit/ink";
import type { Query } from "./data";

export interface TableRow {
  readonly key: string;
  readonly cells: readonly string[];
  readonly tone?: CellTone;
  readonly open?: boolean;
}

export interface Table {
  readonly id: Query["table"];
  readonly owner: string;
  readonly columns: readonly { readonly name: string; readonly w: number }[];
  readonly rows: readonly TableRow[];
}

export interface SchemaState {
  readonly tables: readonly Table[];
  readonly query: Query | null;
}

const HEAD = 16;
const PITCH = 15;
const TOP = HEAD + PITCH + 3;
const TONE: Readonly<Record<Query["by"], CellTone>> = { entry: "read", sales: "write", payments: "write" };

export function drawSchema(host: SVGGElement, w: number, h: number, state: SchemaState, before: SchemaState | undefined): void {
  const ink = new Ink(host, before !== undefined);
  const widths = state.tables.map((t) => t.columns.reduce((sum, c) => sum + c.w, 0));
  const gap = (w - widths.reduce((sum, n) => sum + n, 0)) / (state.tables.length - 1);
  const { query } = state;
  const asked = query !== null && JSON.stringify(query) !== JSON.stringify(before?.query ?? null);
  let x = 0;
  state.tables.forEach((table, i) => {
    const right = x + widths[i]!;
    const mine = query?.table === table.id ? query : null;
    const tone = mine ? TONE[mine.by] : undefined;
    let cx = x;
    table.columns.forEach((column, c) => {
      const read = mine?.columns.includes(column.name);
      if (read) {
        const band = `b${table.id}.${c}`;
        ink.put(band, "rect", { x: cx - 4, y: HEAD, width: column.w - 1, height: h - HEAD, fill: `url(#bp-dots-${tone})`, style: "opacity:0.24" }, tone);
        ink.line(`f${table.id}.${c}`, `M${cx - 4} ${h}V${HEAD}H${cx + column.w - 5}V${h}`, { tone });
        if (asked) ink.arrive(band, 0, 10);
      }
      ink.text(`c${table.id}.${c}`, cx, HEAD + 11, column.name, { tone: read ? tone : "muted" });
      const renamed = before?.tables[i]?.columns[c]?.name;
      ink.wash(`k${table.id}.${c}`, cx - 4, HEAD, column.w - 1, PITCH, renamed !== undefined && renamed !== column.name, "write");
      cx += column.w;
    });
    ink.text(`t${table.id}`, x, 10, table.id, { title: true, tone: "strong" });
    ink.text(`o${table.id}`, right - 6, 10, table.owner, { title: true, end: true });
    ink.line(`r${table.id}`, `M${x} ${TOP - 2.5}H${right - 6}`);
    table.rows.forEach((row, n) => {
      const y = TOP + n * PITCH;
      const old = before?.tables[i]?.rows.find((r) => r.key === row.key);
      const id = `${table.id}/${row.key}`;
      ink.wash(`w${id}`, x - 3, y, widths[i]! - 3, PITCH, before !== undefined && old?.cells.join() !== row.cells.join(), row.tone);
      let cellX = x;
      row.cells.forEach((text, c) => {
        ink.text(`x${id}.${c}`, cellX, y + 11, text, { tone: row.tone, italic: row.open });
        cellX += table.columns[c]!.w;
      });
      if (!old) row.cells.forEach((_, c) => ink.arrive(`x${id}.${c}`, 0, -7));
    });
    if (mine?.missing) {
      const at = x + table.columns.slice(0, table.columns.findIndex((c) => c.name === "place")).reduce((sum, c) => sum + c.w, 0);
      const width = table.columns.find((c) => c.name === "place")!.w;
      ink.line("missing", `M${at - 4} ${HEAD + PITCH + 4}h${width - 3}v${h - HEAD - PITCH - 4}h-${width - 3}z`, { tone: "fail", dash: "3 3" });
      ink.text("missingt", at + width / 2 - 5, h - 8, `no ${mine.missing}`, { tone: "fail", middle: true });
      if (asked) ink.arrive("missingt", 0, 8);
    }
    x = right + gap;
  });
  ink.done();
}
