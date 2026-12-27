import type { Cell, Part, Row, View } from "../kit/types";
import { INSTANCES, usesInbox, usesOutbox, type Message, type World } from "./model";

const tone = (m: Message): "write" | "event" => (m.type === "TicketSold" ? "event" : "write");

function transaction(w: World): Part[] {
  const { tx } = w;
  const settled = tx?.state !== "open";
  const rows: Row[] = [];
  const add = (key: string, table: string, text: string, what: string, tone: "write" | "event"): void => {
    rows.push({ key, cells: [table, text, what], tone: settled ? "muted" : tone, struck: tx?.state === "rolled back" });
  };
  for (const order of tx?.rows.orders ?? []) add(`o${order.id}`, "orders", `${order.id}  ${order.seat}`, "insert", "write");
  for (const id of tx?.rows.refunds ?? []) add(`r${id}`, "orders", String(id), "refund", "write");
  for (const m of tx?.rows.outbox ?? []) add(`m${m.id}`, "outbox", `${m.type} ${m.order}`, "insert", "event");
  const parts: Part[] = [
    {
      kind: "rows",
      id: "tx",
      title: "Transaction",
      count: tx?.state ?? "none",
      columns: [{ w: 62 }, { w: 160 }, { w: 74, end: true }],
      rows,
      max: usesOutbox(w.variant) ? 2 : 1,
    },
  ];
  if (!usesOutbox(w.variant)) {
    const { owed } = w;
    parts.push({
      kind: "rows",
      id: "memory",
      title: "In memory",
      columns: [{ w: 200 }, { w: 96, end: true }],
      rows: owed ? [{ key: String(owed.message.id), cells: [`${owed.message.type} ${owed.message.order}`, owed.state], tone: owed.state === "lost" ? "fail" : owed.state === "published" ? "muted" : "event", struck: owed.state === "lost" }] : [],
      max: 1,
    });
  }
  return parts;
}

function sales(w: World): Part[] {
  const orders: Row[] = [...w.sales.orders.values()].map((o) => ({
    key: String(o.id),
    cells: [String(o.id), o.seat, o.refunded ? "refunded" : "sold"],
    struck: o.refunded,
    tone: "write",
  }));
  const parts: Part[] = [
    { kind: "rows", id: "orders", title: "orders", count: `${orders.length} rows`, columns: [{ w: 90 }, { w: 90 }, { w: 116, end: true }], rows: orders.map((r, i) => (i < 5 ? { ...r, tone: r.struck ? "muted" : undefined } : r)), max: usesOutbox(w.variant) ? 4 : 7 },
  ];
  if (!usesOutbox(w.variant)) return parts;
  const waiting = w.sales.unpublished().length;
  parts.push({
    kind: "rows",
    id: "outbox",
    title: "outbox",
    count: waiting === 0 ? "all published" : `${waiting} to publish`,
    columns: [{ w: 30 }, { w: 160 }, { w: 106, end: true }],
    rows: w.sales.outbox.map((r) => ({
      key: String(r.message.id),
      cells: [String(r.message.id), `${r.message.type} ${r.message.order}`, r.published ? "published" : "waiting"],
      tone: r.published ? "muted" : "event",
    })),
    max: 4,
  });
  return parts;
}

const BATCH = { read: "not yet published", published: "not yet marked", marked: "marked published", lost: "lost with the process" };

function relay(w: World): Part[] {
  const { batch } = w;
  const over = batch?.state === "marked" || batch?.state === "lost";
  return [
    {
      kind: "rows",
      id: "batch",
      title: "Rows in hand",
      count: batch ? BATCH[batch.state] : "none",
      columns: [{ w: 30 }, { w: 200 }],
      rows: (batch?.rows ?? []).map((r) => ({
        key: String(r.message.id),
        cells: [String(r.message.id), `${r.message.type} ${r.message.order}`],
        tone: over ? "muted" : "event",
        struck: batch?.state === "lost",
      })),
      max: 2,
    },
  ];
}

function queue(w: World): Part[] {
  const cells: Cell[] = w.log.map((d, i) => ({
    key: String(i),
    fill: d.state === "waiting" ? "half" : "empty",
    tone: d.state === "acknowledged" ? "muted" : tone(d.message),
    text: `${d.message.type === "TicketSold" ? "Sold" : "Refund"} ${d.message.order}`,
  }));
  const held = w.variant === "keyed" && w.queue.length > 0 && w.queue.every((m) => w.busy.includes(m.order));
  return [
    {
      kind: "cells",
      id: "queue",
      title: "Messages",
      count: held ? "held behind the same order" : `${w.queue.length} waiting`,
      cells,
      size: { w: 90, h: 24 },
      gap: 7,
    },
  ];
}

function consumers(w: World): Part[] {
  return [
    {
      kind: "rows",
      id: "instances",
      columns: [{ w: 78 }, { w: 130 }, { w: 76, end: true }],
      rows: Array.from({ length: INSTANCES }, (_, i) => {
        const m = w.held[i] ?? null;
        return { key: String(i), cells: [`instance ${i + 1}`, m ? `${m.type} ${m.order}` : "", m ? (w.doing[i] ?? "") : "free"], tone: m ? tone(m) : "muted" };
      }),
      max: INSTANCES,
    },
  ];
}

function entry(w: World): Part[] {
  const counts = new Map<number, number>();
  const tickets: Row[] = w.entry.tickets.map((t, i) => {
    const copy = (counts.get(t.order) ?? 0) + 1;
    counts.set(t.order, copy);
    const orphan = !w.sales.orders.has(t.order);
    const stale = !t.voided && Boolean(w.sales.orders.get(t.order)?.refunded);
    const wrong = copy > 1 || orphan;
    return {
      key: `${t.order}-${copy}`,
      cells: [String(t.order), t.seat, copy > 1 ? "second copy" : orphan ? "no such order" : t.voided ? "void" : stale ? "still valid" : "valid"],
      struck: t.voided,
      tone: wrong || stale ? "fail" : i < 5 || t.voided ? undefined : "ok",
    };
  });
  const parts: Part[] = [
    { kind: "rows", id: "tickets", title: "tickets", count: `${w.entry.tickets.length} rows`, columns: [{ w: 80 }, { w: 70 }, { w: 134, end: true }], rows: tickets, max: 5 },
  ];
  if (usesInbox(w.variant)) {
    parts.push({
      kind: "cells",
      id: "inbox",
      title: "inbox",
      count: "handled message ids",
      cells: [...w.entry.inbox].map((id) => ({ key: String(id), text: String(id), tone: id > 5 ? "event" : "muted" })),
      size: { w: 24, h: 20 },
      gap: 5,
    });
  }
  return parts;
}

export function view(w: World): View {
  const parts: Record<string, readonly Part[]> = {
    api: transaction(w),
    "sales-db": sales(w),
    broker: queue(w),
    consumer: consumers(w),
    "entry-db": entry(w),
  };
  if (usesOutbox(w.variant)) parts.relay = relay(w);
  return parts;
}
