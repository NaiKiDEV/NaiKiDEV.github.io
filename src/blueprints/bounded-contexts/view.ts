import type { Cell, CellTone, Part, Row as SheetRow, View } from "../kit/types";
import type { World } from "./model";
import { FIELDS, MissingColumn, SHOW, type EntryTicket, type Field, type Module } from "./data";
import { drawSchema, type SchemaState, type TableRow } from "./schema";
import { RECORD_PITCH, drawRecord, drawTicket, ticketHeight, type RecordState, type TicketState } from "./ticket";

const NAMES: Readonly<Record<Field, string>> = {
  order: "order",
  show: "show",
  seat: "seat",
  price: "price",
  currency: "currency",
  status: "status",
  barcode: "barcode",
  scannedAt: "scanned at",
  providerCharge: "charge id",
  providerStatus: "charge status",
  amountRefunded: "refunded",
};
const GROUPS: readonly Field[] = ["order", "barcode", "providerCharge"];
const WIDTHS: Readonly<Record<Field, number>> = { order: 46, show: 42, seat: 38, price: 48, currency: 58, status: 66, barcode: 72, scannedAt: 66, providerCharge: 64, providerStatus: 84, amountRefunded: 64 };
const MODULES: readonly Module[] = ["sales", "payments", "entry", "catalogue"];
const show = SHOW.replace("performance ", "");

function value(field: Field, v: string | number | null): string {
  if (field === "show") return v ? show : "";
  if (field === "order") return v ? String(v) : "";
  if (field === "price" || field === "amountRefunded") return Number(v).toFixed(2);
  return v === null || v === "" ? "none" : String(v);
}

function record(w: World): Part[] {
  const t = w.currentRow();
  const state: RecordState = {
    rows: FIELDS.map((field) => ({
      key: field,
      name: NAMES[field],
      value: value(field, t[field]),
      tone: (field === "status" || field === "providerStatus") && t[field] === "refunded" ? "write" : "strong",
      group: GROUPS.includes(field),
      use: Object.fromEntries(MODULES.map((m) => [m, w.uses.get(`${m}.${field}`) ?? ""])) as RecordState["rows"][number]["use"],
      fresh: MODULES.filter((m) => w.touched.has(`${m}.${field}`)),
    })),
  };
  return [{ kind: "draw", id: "record", h: 18 + FIELDS.length * RECORD_PITCH + 24, state, draw: (host, width, _, before) => drawRecord(host, width, state, before as RecordState | undefined) }];
}

function oneTable(w: World): Part[] {
  const rows: SheetRow[] = w.one.map((t) => ({ key: String(t.order), cells: FIELDS.map((f) => (t[f] === null ? "" : value(f, t[f]))), tone: t.order === w.focus ? "strong" : "muted" }));
  return [{ kind: "rows", id: "tickets", title: "tickets", count: `${rows.length} rows`, columns: FIELDS.map((f) => ({ w: WIDTHS[f], label: NAMES[f] })), rows, max: 4 }];
}

function ticket(state: TicketState): Part[] {
  return [{ kind: "draw", id: "ticket", h: ticketHeight(3), state, draw: (host, width, _, before) => drawTicket(host, width, state, before as TicketState | undefined) }];
}

function salesTicket(w: World): Part[] {
  const t = w.current();
  if (!t) return ticket({ seat: "", lines: [] });
  return ticket({
    seat: t.seat,
    seatName: w.seatColumn,
    corner: String(t.price),
    lines: [
      { key: "order", name: "order", value: String(t.order), tone: "strong" },
      { key: "status", name: "status", value: t.status, tone: t.status === "refunded" ? "write" : "strong" },
      { key: "refund", name: "can be refunded", value: t.status === "paid" ? "yes" : "no", tone: "strong" },
    ],
  });
}

function read(w: World): EntryTicket | string | null {
  try {
    return w.entryTicket(w.barcode());
  } catch (error) {
    if (error instanceof MissingColumn) return error.message;
    throw error;
  }
}

function entryTicket(w: World): Part[] {
  const t = read(w);
  const lines = (seat: string, used: string, voided: string, tones: readonly CellTone[]): TicketState["lines"] => [
    { key: "seat", name: "seat", value: seat, tone: tones[0] },
    { key: "used", name: "used", value: used, tone: tones[1] },
    { key: "void", name: "void", value: voided, tone: tones[2] },
  ];
  if (typeof t === "string") return ticket({ code: w.barcode(), lines: lines(`no ${t} column`, "unknown", "unknown", ["fail", "fail", "fail"]) });
  if (!t) return ticket({ code: "", lines: lines("none", "none", "none", ["muted", "muted", "muted"]) });
  const stale = w.refunded(t.barcode) && !t.voided;
  return ticket({ code: t.barcode, lines: lines(t.seat, t.usedAt ?? "no", t.voided ? "yes" : "no", ["strong", t.usedAt ? "read" : "strong", stale ? "fail" : t.voided ? "write" : "strong"]) });
}

function adapter(w: World): Part[] {
  const t = w.translation;
  return [
    {
      kind: "rows",
      id: "words",
      columns: [{ w: 110, label: "Provider" }, { w: 62, label: "Payments", end: true }],
      rows: [0, 1].map((i) => ({ key: String(i), cells: [t?.theirs[i] ?? "", t?.ours[i] ?? ""], tone: "strong" })),
      max: 2,
    },
  ];
}

function plan(w: World): Part[] {
  const cells: Cell[] = w.catalogue.map((seat) => ({ key: seat, text: seat, tone: seat === w.asked ? "read" : "muted", fill: seat === w.asked ? "full" : "empty" }));
  return [{ kind: "cells", id: "plan", cells, size: { w: w.variant === "shared" ? 31 : 21, h: 15 }, gap: 3, per: 20 }];
}

const tone = (w: World, order: number): CellTone => (order === w.focus ? "strong" : "muted");
const open = (w: World, order: number): boolean => w.openOrder === order;

function database(w: World): Part[] {
  const row = (order: number, cells: readonly string[]): TableRow => ({ key: String(order), cells, tone: tone(w, order), open: open(w, order) });
  const state: SchemaState = {
    query: w.query,
    tables: [
      { id: "charges", owner: "Payments", columns: [{ name: "order", w: 40 }, { name: "amount", w: 48 }, { name: "state", w: 58 }], rows: w.db.charges.slice(-4).map((c) => row(c.order, [String(c.order), c.amount.amount.toFixed(2), c.state])) },
      { id: "orders", owner: "Sales", columns: [{ name: "order", w: 40 }, { name: w.seatColumn, w: 38 }, { name: "status", w: 60 }], rows: w.db.orders.slice(-4).map((o) => row(o.id, [String(o.id), o.seat, o.status])) },
      { id: "tickets", owner: "Sales", columns: [{ name: "barcode", w: 66 }, { name: w.seatColumn, w: 42 }, { name: "status", w: 60 }], rows: w.db.tickets.slice(-4).map((t) => row(t.order, [t.barcode, t.seat, t.status])) },
      { id: "scans", owner: "Entry", columns: [{ name: "barcode", w: 66 }, { name: "used", w: 40 }], rows: w.db.scans.slice(-4).map((s) => ({ key: s.barcode, cells: [s.barcode, s.at], tone: s.barcode === w.barcode() ? "strong" : "muted" })) },
      { id: "seats", owner: "Catalogue", columns: [{ name: "show", w: 52 }, { name: "seat", w: 40 }], rows: w.db.seats.slice(12, 16).map((s) => ({ key: s.seat, cells: [show, s.seat], tone: s.seat === w.asked ? "read" : "muted" })) },
    ],
  };
  return [{ kind: "draw", id: "schema", h: 100, state, draw: (host, width, h, before) => drawSchema(host, width, h, state, before as SchemaState | undefined) }];
}

function stores(w: World): Record<string, readonly Part[]> {
  const services = w.variant === "services";
  const sales: Part[] = [
    {
      kind: "rows",
      id: "orders",
      columns: [{ w: 42, label: "order" }, { w: 42, label: w.seatColumn }, { w: 48, label: "price" }, { w: 60, label: "status", end: true }],
      rows: w.sales.map((t) => ({ key: String(t.order), cells: [String(t.order), t.seat, t.price.amount.toFixed(2), t.status], tone: tone(w, t.order), open: open(w, t.order) })),
      max: services ? 3 : 4,
    },
  ];
  if (services)
    sales.push({
      kind: "rows",
      id: "outbox",
      title: "outbox",
      columns: [{ w: 126 }, { w: 66, end: true }],
      rows: w.outbox.map((r) => ({ key: r.event.type + r.event.order, cells: [`${r.event.type} ${r.event.order}`, r.published ? "published" : "waiting"], tone: r.published ? "muted" : "event" })),
      max: 1,
    });
  return {
    "sales-db": sales,
    "entry-db": [
      {
        kind: "rows",
        id: "tickets",
        columns: [{ w: 72, label: "barcode" }, { w: 36, label: "seat" }, { w: 46, label: "used" }, { w: 34, label: "void", end: true }],
        rows: w.entry.map((t) => {
          const order = Number(t.barcode.slice(1, 5));
          const stale = order === w.focus && w.refunded(t.barcode) && !t.voided;
          return { key: t.barcode, cells: [t.barcode, t.seat, t.usedAt ?? "no", t.voided ? "yes" : "no"], tone: stale ? "fail" : tone(w, order), open: open(w, order) };
        }),
        max: 4,
      },
    ],
    "pay-db": [
      {
        kind: "rows",
        id: "payments",
        columns: [{ w: 42, label: "order" }, { w: 68, label: "amount" }, { w: 62, label: "state", end: true }],
        rows: w.payments.map((p) => ({ key: String(p.order), cells: [String(p.order), String(p.amount), p.state], tone: tone(w, p.order), open: open(w, p.order) })),
        max: 4,
      },
    ],
    "cat-db": [{ kind: "line", id: "seats", text: `${w.catalogue.length} seats, 1 show` }],
  };
}

export function view(w: World): View {
  if (w.variant === "one") return { ticket: record(w), db: oneTable(w) };
  const shared = { ticket: salesTicket(w), "entry-ticket": entryTicket(w), acl: adapter(w), catalogue: plan(w) };
  return w.variant === "shared" ? { ...shared, db: database(w) } : { ...shared, ...stores(w) };
}
