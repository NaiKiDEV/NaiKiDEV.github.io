import type { CellsPart, Part, RowsPart, View } from "../kit/types";
import { gap } from "./gap";
import { SEATS, TOTAL, hasReadModel, isAsync, plural, priceOf, type World } from "./model";
import { readMap } from "./read-map";
import { reshape } from "./reshape";
import { screen } from "./screen";
import { tablesPart, type Table, type TableRow } from "./tables";

const money = (n: number): string => n.toFixed(2);

type Fact = readonly [name: string, value: string, tone?: "write" | "read" | "event" | "fail" | "ok" | "muted"];

function facts(id: string, label: number, value: number, list: readonly Fact[]): RowsPart {
  return { kind: "rows", id, columns: [{ w: label }, { w: value }], rows: list.map(([name, text, tone], i) => ({ key: String(i), cells: [name, text || "-"], tone: text ? tone : "muted" })), max: list.length };
}

const idle = (text: string): Part => ({ kind: "line", id: "idle", text, tone: "muted" });

function repo(w: World): Part[] {
  const { tx, loaded } = w;
  const objects = w.variant === "one-model" && loaded?.tone === "read";
  if (!tx && !objects) return [idle("no sale yet")];
  const write = tx?.order ? (tx.state === "saved" ? undefined : "write") : "muted";
  const sold = tx?.order ? `${tx.order.seat} sold` : "";
  const read: Fact = ["loads", objects && !tx ? `${TOTAL} seats` : tx ? `${tx.loaded.id} ${tx.loaded.order === null ? "free" : "sold"}, v${tx.loaded.version}` : "", tx?.state === "refused" ? "fail" : undefined];
  const list: Fact[] = [read];
  if (w.variant === "sourced") {
    list.push(["expects", tx?.order ? `version ${tx.loaded.version}` : "", write], ["appends", sold, write], ["position", tx?.position ? String(tx.position) : "", write]);
  } else {
    list.push(["orders", tx?.order ? `add ${tx.order.id}` : "", write], ["seats", sold, write]);
    if (w.variant === "same-tx") list.push(["seat map", sold, write]);
    if (w.variant === "read-store") list.push(["outbox", tx?.order ? `add ${tx.position ?? "event"}` : "", write]);
  }
  return [facts("tx", 64, 76, list)];
}

function orders(w: World, columns: Table["columns"], clerk: boolean): Table {
  const rows: TableRow[] = w.orders.map((o) => ({
    key: String(o.id),
    cells: [String(o.id), o.seat, money(o.price), ...(clerk ? [`clerk ${o.clerk}`] : [])],
    tone: w.sale?.order === o.id ? "write" : "",
  }));
  const { tx } = w;
  if (tx?.order && tx.sent && tx.state === "open") rows.push({ key: String(tx.order.id), cells: [String(tx.order.id), tx.order.seat, money(priceOf(tx.order.seat)), ...(clerk ? ["clerk 2"] : [])], tone: "write", open: true });
  return { id: "orders", title: "orders", count: String(rows.length), columns, rows };
}

function seatRow(w: World, id: string, price: boolean): TableRow {
  const row = w.seats.get(id)!;
  const { tx } = w;
  const open = tx?.state === "open" && tx.sent && tx.order?.seat === id;
  const sold = open || row.order !== null;
  return {
    key: id,
    cells: [id, ...(price ? [money(priceOf(id))] : []), sold ? "sold" : "free", `v${row.version + (open ? 1 : 0)}`],
    tone: open || w.sale?.seat === id ? "write" : sold ? "" : "muted",
    open,
    touched: w.loaded?.seats.has(id) ? w.loaded.tone : undefined,
  };
}

function around(w: World, lines: number): readonly string[] {
  const middle = SEATS.indexOf(w.sale?.seat ?? w.tx?.loaded.id ?? "B7");
  const first = Math.max(0, Math.min(SEATS.length - lines, middle - Math.floor(lines / 2)));
  return SEATS.slice(first, first + lines);
}

function oneDatabase(w: World): Part[] {
  const seats: Table = {
    id: "seats",
    title: "seats",
    count: String(TOTAL),
    columns: [{ w: 22 }, { w: 41 }, { w: 35 }, { w: 18, end: true }],
    rows: SEATS.map((id) => seatRow(w, id, true)),
    blocks: 4,
    between: 13,
  };
  return [tablesPart([orders(w, [{ w: 38 }, { w: 26 }, { w: 46 }, { w: 48, end: true }], true), seats], 185, 16.8)];
}

function writeTables(w: World): Part[] {
  const wide = w.variant === "same-tx";
  const ids = around(w, wide ? 11 : 5);
  const seats: Table = {
    id: "seats",
    title: "seats",
    count: String(TOTAL),
    columns: wide ? [{ w: 30 }, { w: 48 }, { w: 40, end: true }] : [{ w: 22 }, { w: 34 }, { w: 18, end: true }],
    rows: ids.map((id) => seatRow(w, id, false)),
  };
  if (wide) return [tablesPart([orders(w, [{ w: 40 }, { w: 30 }, { w: 48 }, { w: 48, end: true }], true), seats], 190, 15.6)];
  const outbox: Table = {
    id: "outbox",
    title: "outbox",
    count: String(w.outbox.length),
    columns: [{ w: 20 }, { w: 52 }, { w: 48, end: true }],
    rows: w.outbox.map((r) => ({ key: String(r.event.position), cells: [String(r.event.position), `${r.event.seat} sold`, r.done ? "done" : "waiting"], tone: r.done ? "muted" : "event" })),
  };
  return [tablesPart([orders(w, [{ w: 32 }, { w: 22 }, { w: 34, end: true }], false), seats, outbox], 93)];
}

function eventStore(w: World): Part[] {
  const seen = w.replayed[w.replayed.length - 1]?.position ?? 0;
  const rebuilt = w.replayed.length > 0;
  const tape: CellsPart = {
    kind: "cells",
    id: "tape",
    title: "Events by position",
    count: rebuilt ? `replayed to ${seen}` : `read store at ${w.read.position}`,
    cells: w.log.map((e) => {
      const waiting = e.position > w.read.position;
      const replayed = rebuilt && e.position <= seen;
      return { key: String(e.position), text: `${e.position} ${e.seat}`, fill: waiting ? "half" : "empty", tone: waiting || replayed ? "event" : w.sale?.order === e.order ? "write" : "muted" };
    }),
    size: { w: 41, h: 20 },
    gap: 3,
  };
  const seat = w.sale?.seat ?? w.tx?.loaded.id ?? "B7";
  const n = w.load(seat).version;
  return [tape, { kind: "line", id: "stream", text: `stream ${seat}`, value: `${plural(n, "event")}, version ${n}`, tone: n > 0 ? "write" : "muted" }];
}

function lookup(w: World): Part[] {
  const { lookup: q } = w;
  if (!q) return [idle("no query yet")];
  const sale = w.sale?.seat;
  const { answer } = q;
  const missing = w.misses(answer);
  const list: Fact[] = [];
  if (isAsync(w.variant)) {
    list.push(["wants", q.wants === null ? "any position" : `position ${q.wants} or later`]);
    list.push(["store at", `position ${q.at}${q.waiting ? ", waits" : ""}`, q.waiting ? "event" : undefined]);
  } else {
    list.push(["reads", `${TOTAL} rows of the read table`], ["joins", "nothing"]);
  }
  list.push([sale ?? "seat", answer && sale ? (missing ? "free, sold on the write side" : "sold") : "", missing ? "fail" : "write"], ["answers", answer ? `${answer.count} of ${TOTAL} sold` : "", "read"]);
  return [facts("lookup", 76, 234, list)];
}

export function view(w: World): View {
  const parts: Record<string, readonly Part[]> = { client: [screen(w)], repo: repo(w) };
  if (w.variant === "one-model") parts.cmd = [reshape(w, 101, "objects", "seat object")];
  if (w.variant === "split") parts.query = [reshape(w, 101, "rows", "row")];
  if (!hasReadModel(w.variant)) return { ...parts, db: oneDatabase(w) };
  parts.query = lookup(w);
  parts.db = w.variant === "sourced" ? eventStore(w) : writeTables(w);
  parts.readdb = [readMap(w)];
  if (isAsync(w.variant)) parts.projector = [gap(w, 63)];
  return parts;
}
