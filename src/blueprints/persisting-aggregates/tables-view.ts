import { svg } from "../kit/sheets";
import type { CellTone, DrawPart, Part } from "../kit/types";
import type { Change, Database, FeeRow, OrderRow, TicketRow } from "./db";
import { COLUMN_PITCH, ROW } from "./layout";
import { CHAR, appear, changedKeys, flash, title, words, type Area } from "./pen";

interface Column {
  readonly x: number;
  readonly label: string;
  readonly key?: boolean;
}

interface TableRow {
  readonly key: string;
  readonly cells: readonly string[];
  readonly tone?: CellTone;
  readonly gone?: boolean;
  readonly open?: boolean;
}

interface Table {
  readonly columns: readonly Column[];
  readonly rows: readonly TableRow[];
}

const outline = (y: number, w: number, h: number): SVGElement => svg("rect", { x: -4, y, width: w + 8, height: h, fill: "none", stroke: "var(--bp-write)", "stroke-dasharray": "3 3" });

const sansWidth = (text: string): number => text.length * 5.6;

function drawTable(host: SVGGElement, w: number, state: Table, before: Table | undefined): void {
  const changed = changedKeys(before?.rows, state.rows);
  const heads = state.columns.flatMap((c) => [
    title(c.x, 6, c.label),
    ...(c.key ? [svg("line", { x1: c.x, x2: c.x + sansWidth(c.label), y1: 12.5, y2: 12.5, stroke: "var(--muted)" })] : []),
  ]);
  const old: SVGElement[] = [];
  const fresh: SVGElement[] = [];
  const washed: Area[] = [];
  state.rows.forEach((row, i) => {
    const y = ROW + (i + 0.5) * ROW;
    const parts = state.columns.flatMap((column, c) => words(column.x, y, row.cells[c] ?? "", { tone: row.gone ? "muted" : row.tone }));
    if (row.gone) parts.push(svg("line", { class: "bp-strike", x1: -2, x2: w, y1: y, y2: y }));
    if (row.open) parts.push(outline(y - 7.5, w, 15));
    (changed.has(row.key) ? fresh : old).push(...parts);
    if (changed.has(row.key)) washed.push({ x: -3, y: y - 7.5, w: w + 6, h: 15, tone: row.gone ? undefined : row.tone });
  });
  host.replaceChildren(...heads, ...old);
  appear(host, fresh);
  flash(host, washed);
}

function tablePart(rows: number, state: Table): DrawPart {
  return { kind: "draw", id: "rows", h: ROW * (rows + 1), state, draw: (host, w, _h, before) => drawTable(host, w, state, before as Table | undefined) };
}

interface Field {
  readonly key: string;
  readonly value: string;
  readonly tone?: CellTone;
  readonly note?: string;
}

interface Record {
  readonly fields: readonly Field[];
  readonly open: boolean;
}

const VALUE_X = 100;

function drawRecord(host: SVGGElement, w: number, state: Record, before: Record | undefined): void {
  const changed = changedKeys(before?.fields, state.fields);
  const washed: Area[] = [];
  const rows = state.fields.flatMap((f, i) => {
    const y = (i + 0.5) * COLUMN_PITCH;
    const parts = [...words(0, y, f.key, { tone: "muted" }), ...words(VALUE_X, y, f.value, { tone: f.tone })];
    if (f.note) parts.push(...words(VALUE_X + (f.value.length + 1) * CHAR, y, f.note, { tone: "fail" }));
    if (i === 0) parts.push(svg("line", { x1: 0, x2: f.key.length * CHAR, y1: y + 6.5, y2: y + 6.5, stroke: "var(--muted)" }));
    if (changed.has(f.key)) washed.push({ x: VALUE_X - 4, y: y - 7.5, w: w - VALUE_X + 7, h: 15, tone: f.note ? "fail" : f.tone });
    return parts;
  });
  host.replaceChildren(...rows, ...(state.open ? [outline(-3, w, state.fields.length * COLUMN_PITCH + 4)] : []));
  flash(host, washed);
}

const ORDER_COLUMNS = ["id", "performance_id", "status", "total_amount", "total_currency", "version"] as const;

function orderPart(db: Database): DrawPart {
  const change = db.changes.find((c) => c.table === "orders");
  const before = (change?.before as OrderRow | null | undefined) ?? null;
  const row = (change?.after as OrderRow | null | undefined) ?? [...db.orders.values()][0] ?? null;
  const fields = ORDER_COLUMNS.map((key): Field => {
    if (!row) return { key, value: "" };
    const value = String(row[key]);
    const written = change !== undefined && (change.verb === "insert" || (before !== null && String(before[key]) !== value));
    return { key, value, ...(written ? { tone: "write" as const } : {}), ...(key === "version" && db.missed !== null ? { note: `not ${db.missed}` } : {}) };
  });
  const state: Record = { fields, open: change?.open ?? false };
  return { kind: "draw", id: "record", h: ORDER_COLUMNS.length * COLUMN_PITCH, state, draw: (host, w, _h, was) => drawRecord(host, w, state, was as Record | undefined) };
}

function childRows<T extends TicketRow | FeeRow>(stored: readonly T[], changes: readonly Change[], n: (row: T) => number, cells: (row: T) => string[]): TableRow[] {
  const gone = changes.filter((c) => c.verb === "delete");
  const written = new Map(changes.filter((c) => c.verb !== "delete").map((c) => [c.n, c]));
  const old = gone.map((c): { n: number; row: TableRow } => ({ n: c.n, row: { key: `gone ${c.n}`, cells: cells(c.before as T), gone: true, open: c.open } }));
  const removed = new Set(gone.map((c) => c.n));
  const kept = stored.filter((r) => !removed.has(n(r)) || written.has(n(r)));
  const fresh = [...written.values()].filter((c) => !kept.some((r) => n(r) === c.n)).map((c) => c.after as T);
  const live = [...kept, ...fresh].map((r): { n: number; row: TableRow } => {
    const change = written.get(n(r));
    const row = (change?.after as T | undefined) ?? r;
    return { n: n(r), row: { key: String(n(r)), cells: cells(row), ...(change ? { tone: "write" as const, open: change.open } : {}) } };
  });
  const replaced = live.some((l) => removed.has(l.n));
  const all = replaced ? [...old, ...live] : [...old, ...live].sort((a, b) => a.n - b.n);
  return all.map((x) => x.row);
}

export function tableParts(db: Database): { [piece: string]: readonly Part[] } {
  const of = (table: string): Change[] => db.changes.filter((c) => c.table === table);
  return {
    "t-orders": [orderPart(db)],
    "t-tickets": [
      tablePart(2, {
        columns: [{ x: 0, label: "order", key: true }, { x: 40, label: "no", key: true }, { x: 66, label: "seat" }, { x: 104, label: "amount" }, { x: 154, label: "currency" }],
        rows: childRows(db.ticketRows(), of("tickets"), (r) => r.number, (r) => [String(r.order_id), String(r.number), r.seat, r.price_amount, r.price_currency]),
      }),
    ],
    "t-fees": [
      tablePart(3, {
        columns: [{ x: 0, label: "order", key: true }, { x: 33, label: "pos", key: true }, { x: 57, label: "name" }, { x: 143, label: "amount" }, { x: 188, label: "cur" }],
        rows: childRows(db.feeRows(), of("fees"), (r) => r.position, (r) => [String(r.order_id), String(r.position), r.name, r.price_amount, r.price_currency]),
      }),
    ],
  };
}
