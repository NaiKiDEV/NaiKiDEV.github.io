import type { BlueprintRuntime, RunContext } from "../kit/types";
import { ONE_COLUMNS, PRICE, SHOW, SeatTaken, World, type OutboxRow, type SalesEvent, type SalesTicket, type VariantId } from "./model";

const worlds = new Map<string, World>();

function world(variant: string): World {
  let w = worlds.get(variant);
  if (!w) {
    w = new World(variant as VariantId);
    worlds.set(variant, w);
  }
  return w;
}

const owns = (ctx: RunContext): boolean => ctx.variant === "modules" || ctx.variant === "services";


function store(ctx: RunContext, context: "sales" | "entry" | "pay" | "cat"): string {
  if (!owns(ctx)) return `c-${context}-db`;
  return { sales: "c-sales-sdb", entry: "c-entry-edb", pay: "c-pay-pdb", cat: "c-cat-cdb" }[context];
}

function paint(ctx: RunContext, w: World): void {
  for (const [piece, text] of Object.entries(w.marks())) ctx.mark(piece, text);
}


async function receive(ctx: RunContext, w: World, event: SalesEvent, relayed: boolean): Promise<void> {
  const name = `${relayed ? "relay: " : ""}${event.type} ${event.order}`;
  await ctx.hop("e-sales-entry", name, { tone: "event", ms: 520 });
  const write = event.type === "TicketSold" ? `INSERT ticket ${event.barcode}` : `UPDATE ${event.barcode} voided`;
  await ctx.hop("c-entry-edb", write, { tone: "event", ms: 240 });
  paint(ctx, w);
}


async function relay(ctx: RunContext, w: World): Promise<void> {
  if (ctx.variant !== "services") return;
  for (let event = w.deliver(performance.now()); event; event = w.deliver(performance.now())) await receive(ctx, w, event, true);
}

async function drain(ctx: RunContext, w: World): Promise<void> {
  if (ctx.variant !== "services") return;
  const now = performance.now();
  for (const row of w.outbox) {
    ctx.note(`outbox: ${row.event.type} ${row.event.order}, relay in ${(Math.max(0, row.due - now) / 1000).toFixed(1)} s`, "event");
  }
  for (let due = w.nextDue(); due !== null; due = w.nextDue()) {
    const left = due - performance.now();
    if (left > 0) {
      const before = performance.now();
      await ctx.wait(left);
      if (performance.now() - before < left / 2) return;
    }
    await relay(ctx, w);
  }
}

const inOutbox = (row: OutboxRow): string => `${row.event.type} ${row.event.order} is still in Sales' outbox`;

async function sell(ctx: RunContext): Promise<void> {
  const w = world(ctx.variant);
  await relay(ctx, w);
  const seat = w.nextSeat();
  if (!seat) {
    ctx.note(`${SHOW} is sold out`, "fail");
    return;
  }
  await ctx.hop("c-client-sales", `POST /orders  seat ${seat}`, { ms: 420 });

  switch (ctx.variant) {
    case "one":
      await ctx.hop("c-sales-db", `SELECT ${SHOW} seat ${seat}`, { ms: 280 });
      await ctx.hop("c-sales-db", w.seatExists(seat) ? "1 row" : "0 rows", { back: true, ms: 280, tone: "read" });
      break;
    case "shared":
      await ctx.hop("c-sales-db", `SELECT ${seat} from Catalogue's seats`, { ms: 280 });
      await ctx.hop("c-sales-db", w.seatExists(seat) ? "1 row" : "0 rows", { back: true, ms: 280, tone: "read" });
      break;
    default: {
      const call = ctx.variant === "services" ? `GET /shows/12/seats/${seat}` : `look up seat ${seat}`;
      await ctx.hop("c-sales-cat", call, { ms: 320, tone: "read" });
      await ctx.hop("c-cat-cdb", `SELECT seat ${seat}`, { ms: 220, tone: "read" });
      await ctx.hop("c-cat-cdb", w.seatExists(seat) ? "1 row" : "0 rows", { back: true, ms: 220, tone: "read" });
      await ctx.hop("c-sales-cat", w.seatExists(seat) ? `${seat} exists` : "no such seat", { back: true, ms: 320, tone: "read" });
    }
  }
  if (!w.seatExists(seat)) {
    await ctx.hop("c-client-sales", "404 Not Found", { back: true, tone: "fail" });
    return;
  }

  const make = ctx.variant === "one" ? `new ticket, ${seat} at ${PRICE}` : `sell ${seat} at ${PRICE}`;
  await ctx.hop("c-sales-ticket", make, { ms: 200 });
  let ticket: SalesTicket;
  try {
    ticket = w.reserve(seat);
  } catch (err) {
    if (!(err instanceof SeatTaken)) throw err;
    await ctx.hop("c-sales-ticket", "seat taken", { back: true, ms: 200, tone: "fail" });
    await ctx.hop("c-client-sales", "409 Conflict", { back: true, tone: "fail" });
    return;
  }
  await ctx.hop("c-sales-ticket", `ticket ${ticket.order}`, { back: true, ms: 200 });

  if (ctx.variant === "one") {
    await ctx.hop("c-sales-pay", `charge ticket ${ticket.order}`, { ms: 260 });
    const raw = w.chargeOne(ticket);
    await ctx.hop("c-pay-psp", `POST /v1/charges amount=${raw.amount} currency=${raw.currency}`, { ms: 420 });
    await ctx.hop("c-pay-psp", `{ id: "${raw.id}", status: "${raw.status}" }`, { back: true, ms: 420 });
    await ctx.hop("c-sales-pay", `provider status ${raw.status}, on the ticket`, { back: true, ms: 260 });
    await ctx.hop("c-sales-db", `INSERT ticket, ${ONE_COLUMNS} columns`, { ms: 300 });
    w.commitSale(ticket);
    paint(ctx, w);
    await ctx.hop("c-sales-db", "1 row", { back: true, ms: 300 });
  } else {
    const ask = ctx.variant === "services" ? `POST /payments  ${PRICE}` : `charge ${ticket.order}, ${PRICE}`;
    await ctx.hop("c-sales-pay", ask, { ms: 300 });
    await ctx.hop("c-pay-acl", `charge ${PRICE}`, { ms: 200 });
    const r = w.chargeTranslated(ticket);
    await ctx.hop("c-acl-psp", r.request, { ms: 420 });
    await ctx.hop("c-acl-psp", r.reply, { back: true, ms: 420 });
    await ctx.hop("c-pay-acl", `${r.state}, ref ${r.reference}`, { back: true, ms: 200 });
    await ctx.hop(store(ctx, "pay"), ctx.variant === "shared" ? `INSERT charges ${ticket.order}` : `INSERT payment ${ticket.order}`, { ms: 240 });
    paint(ctx, w);
    await ctx.hop(store(ctx, "pay"), "1 row", { back: true, ms: 240 });
    const paid = r.state === "captured";
    await ctx.hop("c-sales-pay", paid ? "paid" : r.state, { back: true, ms: 300, tone: paid ? "write" : "fail" });
    if (!paid) {
      await ctx.hop("c-client-sales", "402 Payment Required", { back: true, tone: "fail" });
      return;
    }

    if (ctx.variant === "shared") {
      await ctx.hop("c-sales-db", "INSERT orders, tickets", { ms: 300 });
      w.commitSale(ticket);
      paint(ctx, w);
      await ctx.hop("c-sales-db", "2 rows", { back: true, ms: 300 });
    } else if (ctx.variant === "modules") {
      await ctx.hop("c-sales-sdb", `INSERT order ${ticket.order}`, { ms: 260 });
      const event = w.commitSale(ticket);
      if (event) await receive(ctx, w, event, false);
      await ctx.hop("c-sales-sdb", "commit", { back: true, ms: 260 });
    } else {
      await ctx.hop("c-sales-sdb", `INSERT order ${ticket.order} + outbox`, { ms: 260 });
      w.commitSale(ticket);
      ctx.mark("sales-db", w.marks()["sales-db"] ?? "");
      await ctx.hop("c-sales-sdb", "commit", { back: true, ms: 260 });
    }
  }

  await ctx.hop("c-client-sales", `201 Created  ${ticket.barcode}`, { back: true, ms: 420, tone: "ok" });
  ctx.mark("client", ticket.barcode, "ok");
  await drain(ctx, w);
}

async function scan(ctx: RunContext): Promise<void> {
  const w = world(ctx.variant);
  await relay(ctx, w);
  const barcode = w.focusBarcode();
  if (!barcode) {
    ctx.note("no ticket to scan", "fail");
    return;
  }
  await ctx.hop("c-scanner-entry", `scan ${barcode}`, { ms: 380 });
  await relay(ctx, w);

  let result: { refused: string | null; at: string };
  switch (ctx.variant) {
    case "one": {
      await ctx.hop("c-entry-db", "SELECT * FROM tickets", { ms: 280 });
      await ctx.hop("c-entry-db", `1 row, ${ONE_COLUMNS} columns`, { back: true, ms: 280 });
      await ctx.hop("c-entry-ticket", "check ticket", { ms: 200 });
      result = w.scan(barcode);
      await ctx.hop("c-entry-ticket", result.refused ?? "yes", { back: true, ms: 200, tone: result.refused ? "fail" : "read" });
      if (!result.refused) {
        await ctx.hop("c-entry-db", "mark ticket scanned", { ms: 260, tone: "write" });
        await ctx.hop("c-entry-db", "1 row", { back: true, ms: 260, tone: "write" });
      }
      break;
    }
    case "shared": {
      await ctx.hop("c-entry-db", "SELECT barcode, seat FROM tickets", { ms: 280 });
      const found = w.entryTicket(barcode);
      await ctx.hop("c-entry-db", found ? `${found.seat}, ${found.usedAt ? `scanned ${found.usedAt}` : "no scan"}` : "0 rows", { back: true, ms: 280 });
      await ctx.hop("c-entry-eticket", "check ticket", { ms: 200 });
      result = w.scan(barcode);
      await ctx.hop("c-entry-eticket", result.refused ?? "ok", { back: true, ms: 200, tone: result.refused ? "fail" : "read" });
      if (!result.refused) {
        await ctx.hop("c-entry-db", "INSERT scans", { ms: 260, tone: "write" });
        await ctx.hop("c-entry-db", "1 row", { back: true, ms: 260, tone: "write" });
      }
      break;
    }
    default: {
      await ctx.hop("c-entry-edb", `SELECT ticket ${barcode}`, { ms: 260 });
      const found = w.entryTicket(barcode);
      const state = !found ? "0 rows" : found.voided ? "voided" : found.usedAt ? `used ${found.usedAt}` : "valid";
      await ctx.hop("c-entry-edb", state, { back: true, ms: 260 });
      await ctx.hop("c-entry-eticket", "check ticket", { ms: 200 });
      result = w.scan(barcode);
      await ctx.hop("c-entry-eticket", result.refused ?? "ok", { back: true, ms: 200, tone: result.refused ? "fail" : "read" });
      if (!result.refused) {
        await ctx.hop("c-entry-edb", `mark used at ${result.at}`, { ms: 240, tone: "write" });
        await ctx.hop("c-entry-edb", "1 row", { back: true, ms: 240, tone: "write" });
      }
    }
  }
  paint(ctx, w);
  const gap = ctx.variant === "services" ? w.pending(barcode) : null;

  if (result.refused) {
    await ctx.hop("c-scanner-entry", `refuse: ${result.refused}`, { back: true, ms: 380, tone: "fail" });
    ctx.mark("scanner", "refused", "fail");
    if (gap) ctx.note(inOutbox(gap), "fail");
    return;
  }
  const wrong = w.salesStatus(barcode) === "refunded";
  await ctx.hop("c-scanner-entry", `admit ${barcode}`, { back: true, ms: 380, tone: wrong ? "fail" : "ok" });
  ctx.mark("scanner", wrong ? "admitted, refunded" : "admitted", wrong ? "fail" : "ok");
  if (wrong) ctx.note(gap ? inOutbox(gap) : "the ticket row says refunded, but Entry's query never reads its status", "fail");
}

async function rollback(ctx: RunContext): Promise<void> {
  if (ctx.variant === "shared") await ctx.hop("c-sales-db", "ROLLBACK", { ms: 240, tone: "fail" });
}

async function refund(ctx: RunContext): Promise<void> {
  const w = world(ctx.variant);
  await refundOrder(ctx, w);
  await drain(ctx, w);
}

async function refundScan(ctx: RunContext): Promise<void> {
  if (await refundOrder(ctx, world(ctx.variant))) await scan(ctx);
}

async function refundOrder(ctx: RunContext, w: World): Promise<boolean> {
  await relay(ctx, w);
  const order = w.refundable();
  if (order === null) {
    ctx.note("no paid order to refund", "fail");
    return false;
  }
  await ctx.hop("c-client-sales", `POST /orders/${order}/refund`, { ms: 420 });

  if (ctx.variant === "one") {
    const row = w.one.find((t) => t.order === order);
    await ctx.hop("c-sales-pay", `refund ticket ${order}`, { ms: 260 });
    const raw = w.refundOne(order);
    await ctx.hop("c-pay-psp", `POST /v1/refunds charge=${row?.providerCharge} amount=${raw?.amount ?? 0}`, { ms: 420 });
    await ctx.hop("c-pay-psp", `{ id: "${raw?.id}", status: "${raw?.status}" }`, { back: true, ms: 420 });
    await ctx.hop("c-sales-pay", `provider status ${row?.providerStatus}, on the ticket`, { back: true, ms: 260 });
    if (raw?.status !== "succeeded") {
      await ctx.hop("c-client-sales", "502 Bad Gateway", { back: true, tone: "fail" });
      return false;
    }
    await ctx.hop("c-sales-ticket", "refund ticket", { ms: 200 });
    w.commitRefund(order);
    await ctx.hop("c-sales-ticket", "refunded", { back: true, ms: 200 });
    await ctx.hop("c-sales-db", "UPDATE ticket status and provider status", { ms: 300 });
    await ctx.hop("c-sales-db", "1 row", { back: true, ms: 300 });
  } else {
    await ctx.hop("c-sales-ticket", "refund ticket", { ms: 200 });
    await ctx.hop("c-sales-ticket", "allowed", { back: true, ms: 200 });
    if (ctx.variant === "shared") await ctx.hop("c-sales-db", "BEGIN", { ms: 200 });
    const ask = ctx.variant === "services" ? `POST /payments/${order}/refund` : `refund ${order}`;
    await ctx.hop("c-sales-pay", ask, { ms: 300 });
    await ctx.hop(store(ctx, "pay"), ctx.variant === "shared" ? `SELECT charges ${order}` : `SELECT payment ${order}`, { ms: 220, tone: "read" });
    const before = (ctx.variant === "shared" ? w.db.charges : w.payments).find((p) => p.order === order);
    await ctx.hop(store(ctx, "pay"), before ? `${before.amount}, ${before.state}` : "0 rows", { back: true, ms: 220, tone: "read" });
    await ctx.hop("c-pay-acl", `refund ${before?.amount ?? PRICE}`, { ms: 200 });
    const r = w.refundTranslated(order);
    if (!r) {
      await ctx.hop("c-pay-acl", "no payment", { back: true, tone: "fail" });
      await rollback(ctx);
      return false;
    }
    await ctx.hop("c-acl-psp", r.request, { ms: 420 });
    await ctx.hop("c-acl-psp", r.reply, { back: true, ms: 420 });
    await ctx.hop("c-pay-acl", r.state, { back: true, ms: 200 });
    await ctx.hop(store(ctx, "pay"), `UPDATE ${ctx.variant === "shared" ? "charges" : "payment"} ${order}: ${r.state}`, { ms: 240 });
    paint(ctx, w);
    await ctx.hop(store(ctx, "pay"), "1 row", { back: true, ms: 240 });
    const done = r.state === "refunded";
    await ctx.hop("c-sales-pay", r.state, { back: true, ms: 300, tone: done ? "write" : "fail" });
    if (!done) {
      await rollback(ctx);
      await ctx.hop("c-client-sales", "502 Bad Gateway", { back: true, tone: "fail" });
      return false;
    }
    if (ctx.variant === "shared") {
      await ctx.hop("c-sales-db", "UPDATE order and ticket status", { ms: 300 });
      await ctx.hop("c-sales-db", "2 rows", { back: true, ms: 300 });
      await ctx.hop("c-sales-db", "COMMIT", { ms: 240 });
      w.commitRefund(order);
      await ctx.hop("c-sales-db", "committed", { back: true, ms: 240 });
    } else if (ctx.variant === "modules") {
      await ctx.hop("c-sales-sdb", `UPDATE order ${order}`, { ms: 260 });
      const event = w.commitRefund(order);
      if (event) await receive(ctx, w, event, false);
      await ctx.hop("c-sales-sdb", "commit", { back: true, ms: 260 });
    } else {
      await ctx.hop("c-sales-sdb", `UPDATE order ${order} + outbox`, { ms: 260 });
      w.commitRefund(order);
      await ctx.hop("c-sales-sdb", "commit", { back: true, ms: 260 });
    }
  }
  paint(ctx, w);
  await ctx.hop("c-client-sales", `200 OK  ${order} refunded`, { back: true, ms: 420, tone: "ok" });
  return true;
}

export const runtime: BlueprintRuntime = {
  scenarios: { sell, scan, refund, "refund-scan": refundScan },
  reset: () => worlds.clear(),
  marks: (variant) => world(variant).marks(),
};
