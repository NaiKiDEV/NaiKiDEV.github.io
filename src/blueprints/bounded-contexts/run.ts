import type { BlueprintRuntime, RunContext } from "../kit/types";
import { World } from "./model";
import { MissingColumn, PRICE, SHOW, type SalesEvent, type SalesTicket, type VariantId } from "./data";
import { view } from "./view";

const RELAY_MS = 1000;
const worlds = new Map<string, World>();

function world(variant: string): World {
  let w = worlds.get(variant);
  if (!w) {
    w = new World(variant as VariantId);
    worlds.set(variant, w);
  }
  return w;
}

async function begin(ctx: RunContext): Promise<World> {
  worlds.delete(ctx.variant);
  await ctx.wait(0);
  return world(ctx.variant);
}

const SALES: Readonly<Record<VariantId, string>> = { one: "c-sales-db", shared: "c-sales-db", modules: "c-sales-sdb", services: "c-sales-sdb" };
const ENTRY: Readonly<Record<VariantId, string>> = { one: "c-entry-db", shared: "c-entry-db", modules: "c-entry-edb", services: "c-entry-edb" };

async function receive(ctx: RunContext, w: World, event: SalesEvent): Promise<void> {
  await ctx.hop("e-sales-entry", `${event.type} for ${event.barcode}`, { tone: "event", ms: 620, carry: `${event.type} ${event.order}` });
  await ctx.hop("c-entry-edb", event.type === "TicketSold" ? `store ticket ${event.barcode}` : `mark ticket ${event.barcode} void`, { tone: "event", ms: 340, carry: event.type === "TicketSold" ? event.barcode : "void" });
  w.handle(event);
}

async function relay(ctx: RunContext, w: World): Promise<void> {
  const row = w.unpublished();
  if (!row) return;
  await ctx.wait(RELAY_MS);
  await receive(ctx, w, row.event);
  row.published = true;
}

async function lookUp(ctx: RunContext, w: World, seat: string): Promise<void> {
  if (w.variant === "one") {
    await ctx.hop("c-sales-db", `is seat ${seat} sold?`, { tone: "read", ms: 420, carry: `${seat} sold?` });
    await ctx.hop("c-sales-db", "no", { back: true, tone: "read", ms: 420, carry: "no" });
    return;
  }
  if (w.variant === "shared") {
    await ctx.hop("c-sales-db", `read seat ${seat} from Catalogue's table`, { tone: "read", ms: 340, carry: `seat ${seat}?` });
    w.seatExists(seat);
    w.query = { by: "sales", table: "seats", columns: ["show", "seat"] };
    await ctx.hop("c-sales-db", "1 row", { back: true, tone: "read", ms: 340, carry: "1 row" });
    return;
  }
  await ctx.hop("c-sales-cat", `does seat ${seat} exist?`, { tone: "read", ms: 460, carry: `seat ${seat}?` });
  const found = w.seatExists(seat);
  await ctx.hop("c-sales-cat", found ? `${seat} exists` : "no such seat", { back: true, tone: "read", ms: 460, carry: found ? "yes" : "no" });
}

async function charge(ctx: RunContext, w: World, ticket: SalesTicket): Promise<void> {
  const { variant } = w;
  await ctx.hop("c-sales-pay", `charge ${PRICE} for order ${ticket.order}`, { ms: 400, carry: `charge ${PRICE}` });
  if (variant === "one") {
    await ctx.hop("c-pay-psp", "charge 4500 eur", { ms: 380, carry: "4500 eur" });
    await ctx.hop("c-pay-psp", "succeeded", { back: true, ms: 380, carry: "succeeded" });
    w.chargeOne();
    await ctx.hop("c-pay-ticket", "the provider's charge id and status, written on the ticket", { ms: 340, carry: "charge id, status" });
    await ctx.hop("c-sales-pay", "charged", { back: true, ms: 340, carry: "charged" });
    return;
  }
  await ctx.hop("c-pay-acl", `charge ${PRICE}`, { ms: 260, carry: String(PRICE) });
  const asked = w.ask(ticket.price);
  await ctx.hop("c-acl-psp", `charge ${asked}`, { ms: 340, carry: asked });
  const result = w.chargeTranslated(ticket);
  await ctx.hop("c-acl-psp", result.raw.status, { back: true, ms: 340, carry: result.raw.status });
  w.answered(result.raw.status, result.state);
  await ctx.hop("c-pay-acl", result.state, { back: true, ms: 260, carry: result.state });
  if (variant === "shared") await ctx.hop("c-pay-db", `store the charge for order ${ticket.order}`, { ms: 320, carry: result.state });
  w.savePayment(ticket, result);
  w.query = { by: "payments", table: "charges", columns: ["order", "amount", "state"] };
  await ctx.hop("c-sales-pay", "paid", { back: true, ms: 380, carry: "paid" });
}

async function store(ctx: RunContext, w: World, ticket: SalesTicket): Promise<void> {
  const arrow = SALES[w.variant];
  if (w.variant === "one") {
    await ctx.hop("c-sales-ticket", "status paid", { ms: 300, carry: "paid" });
    w.markPaid();
    await ctx.hop(arrow, `insert the ticket with ${SHOW}, price, barcode and charge`, { ms: 460, carry: "1 row, 11 columns" });
    w.commitSale(ticket);
    return;
  }
  if (w.variant === "shared") {
    await ctx.hop(arrow, `insert order ${ticket.order} and its ticket`, { ms: 380, carry: "order, ticket" });
    w.commitSale(ticket);
    w.query = null;
    return;
  }
  await ctx.hop(arrow, `insert order ${ticket.order}`, { ms: 360, carry: w.variant === "services" ? "order, outbox row" : `order ${ticket.order}` });
  const event = w.commitSale(ticket);
  if (w.variant === "services" || !event) return;
  w.openOrder = ticket.order;
  await receive(ctx, w, event);
  await ctx.hop(arrow, "both changes committed in one transaction", { back: true, ms: 300, tone: "ok", carry: "commit" });
  w.openOrder = null;
}

async function sell(ctx: RunContext): Promise<void> {
  const w = await begin(ctx);
  const seat = w.nextSeat();
  w.touched.clear();
  await ctx.hop("c-client-sales", `sell seat ${seat}`, { ms: 420, carry: `sell ${seat}` });
  await lookUp(ctx, w, seat);
  if (w.variant === "one") await ctx.hop("c-sales-ticket", `new ticket, seat ${seat} at ${PRICE}`, { ms: 320, carry: `${seat}, ${PRICE}` });
  const ticket = w.reserve(seat);
  await charge(ctx, w, ticket);
  await store(ctx, w, ticket);
  await ctx.hop("c-client-sales", `sold, barcode ${ticket.barcode}`, { back: true, ms: 420, tone: "ok", carry: ticket.barcode });
  ctx.mark("client", `${ticket.order} sold`, "ok");
  await relay(ctx, w);
}

async function check(ctx: RunContext, w: World, barcode: string): Promise<{ refused: string | null; at: string } | null> {
  const { variant } = w;
  const arrow = ENTRY[variant];
  const toTicket = variant === "one" ? "c-entry-ticket" : "c-entry-eticket";
  if (variant === "shared") {
    await ctx.hop(arrow, "read barcode and seat from Sales' tickets", { tone: "read", ms: 420, carry: "barcode, seat" });
    w.query = { by: "entry", table: "tickets", columns: ["barcode", "seat"] };
    try {
      w.entryTicket(barcode);
    } catch (error) {
      if (!(error instanceof MissingColumn)) throw error;
      w.query = { by: "entry", table: "tickets", columns: ["barcode"], missing: error.message };
      ctx.mark("entry-ticket", "query failed", "fail");
      await ctx.hop(arrow, `there is no ${error.message} column`, { back: true, tone: "fail", ms: 420, carry: `no ${error.message} column` });
      return null;
    }
    await ctx.hop(arrow, "1 row", { back: true, tone: "read", ms: 420, carry: "1 row" });
  } else {
    await ctx.hop(arrow, `load ticket ${barcode}`, { tone: "read", ms: 380, carry: barcode });
    await ctx.hop(arrow, "1 row", { back: true, tone: "read", ms: 380, carry: variant === "one" ? "1 row, 11 columns" : "1 row" });
  }
  const inside = variant === "one" || variant === "shared";
  if (inside) await ctx.hop(toTicket, "may this guest enter?", { tone: "read", ms: 300, carry: "may enter?" });
  else await ctx.wait(240);
  const result = w.scan(barcode);
  if (inside) await ctx.hop(toTicket, result.refused ?? "yes", { back: true, tone: result.refused ? "fail" : "read", ms: 300, carry: result.refused ?? "yes" });
  if (!result.refused) await ctx.hop(arrow, `used at ${result.at}`, { tone: "write", ms: 380, carry: `used ${result.at}` });
  return result;
}

async function scanTicket(ctx: RunContext, w: World): Promise<void> {
  const barcode = w.barcode();
  await ctx.hop("c-scanner-entry", `scan ${barcode}`, { tone: "read", ms: 380, carry: barcode });
  const result = await check(ctx, w, barcode);
  if (!result) {
    await ctx.hop("c-scanner-entry", "the check failed", { back: true, tone: "fail", ms: 380, carry: "error" });
    ctx.mark("scanner", "can't check", "fail");
    return;
  }
  const wrong = !result.refused && w.refunded(barcode);
  const bad = wrong || result.refused !== null;
  await ctx.hop("c-scanner-entry", result.refused ? `refused, ${result.refused}` : "admitted", { back: true, tone: bad ? "fail" : "ok", ms: 380, carry: result.refused ? "refused" : "admitted" });
  ctx.mark("scanner", result.refused ? "refused" : wrong ? "refunded, let in" : "admitted", wrong ? "fail" : "ok");
}

async function scan(ctx: RunContext): Promise<void> {
  const w = await begin(ctx);
  await scanTicket(ctx, w);
}

async function refundOrder(ctx: RunContext, w: World): Promise<void> {
  const { variant } = w;
  const order = w.refundable();
  w.touched.clear();
  await ctx.hop("c-client-sales", `refund order ${order}`, { ms: 420, carry: `refund ${order}` });
  if (variant === "one") {
    await ctx.hop("c-sales-pay", `refund ticket ${order}`, { ms: 360, carry: `refund ${order}` });
    await ctx.hop("c-pay-psp", "refund 4500", { ms: 380, carry: "refund 4500" });
    await ctx.hop("c-pay-psp", "succeeded", { back: true, ms: 380, carry: "succeeded" });
    w.refundOne(order);
    await ctx.hop("c-pay-ticket", "the provider's refund, written on the ticket", { ms: 340, carry: "refunded 45.00" });
    await ctx.hop("c-sales-pay", "refunded", { back: true, ms: 340, carry: "refunded" });
    await ctx.hop("c-sales-ticket", "status refunded", { ms: 320, carry: "refunded" });
    w.commitRefund(order);
    await ctx.hop("c-sales-db", "update the row", { ms: 460, carry: "1 row" });
  } else {
    if (variant === "shared") {
      await ctx.hop("c-sales-db", "begin a transaction", { ms: 320, carry: "begin" });
      w.openOrder = order;
      ctx.mark("db", "transaction open", "write");
    }
    await ctx.hop("c-sales-pay", `refund order ${order}`, { ms: 400, carry: `refund ${order}` });
    const amount = w.payment(order)!.amount;
    await ctx.hop("c-pay-acl", `refund ${amount}`, { ms: 260, carry: String(amount) });
    const asked = w.ask(amount);
    await ctx.hop("c-acl-psp", `refund ${asked}`, { ms: 340, carry: `refund ${asked}` });
    const result = w.refundTranslated(order);
    await ctx.hop("c-acl-psp", result.raw.status, { back: true, ms: 340, carry: result.raw.status });
    w.answered(`refund ${result.raw.status}`, result.state);
    await ctx.hop("c-pay-acl", result.state, { back: true, ms: 260, carry: result.state });
    if (variant === "shared") await ctx.hop("c-pay-db", `charge ${order} refunded`, { ms: 320, carry: result.state });
    w.payment(order)!.state = result.state;
    w.query = { by: "payments", table: "charges", columns: ["state"] };
    await ctx.hop("c-sales-pay", "refunded", { back: true, ms: 380, carry: "refunded" });
    if (variant === "shared") {
      await ctx.hop("c-sales-db", "order and ticket refunded, commit", { ms: 400, carry: "2 rows, commit" });
      w.commitRefund(order);
      w.openOrder = null;
      w.query = { by: "sales", table: "tickets", columns: ["status"] };
      ctx.mark("db", "committed", "ok");
    } else {
      await ctx.hop("c-sales-sdb", `order ${order} refunded`, { ms: 360, carry: variant === "services" ? "order, outbox row" : "refunded" });
      const event = w.commitRefund(order);
      if (variant === "modules" && event) {
        w.openOrder = order;
        await receive(ctx, w, event);
        await ctx.hop("c-sales-sdb", "both changes committed in one transaction", { back: true, ms: 300, tone: "ok", carry: "commit" });
        w.openOrder = null;
      }
    }
  }
  await ctx.hop("c-client-sales", `order ${order} refunded`, { back: true, ms: 420, tone: "ok", carry: "refunded" });
  ctx.mark("client", `${order} refunded`, "ok");
}

async function refund(ctx: RunContext): Promise<void> {
  const w = await begin(ctx);
  await refundOrder(ctx, w);
  await relay(ctx, w);
}

async function refundScan(ctx: RunContext): Promise<void> {
  const w = await begin(ctx);
  await refundOrder(ctx, w);
  await scanTicket(ctx, w);
  await relay(ctx, w);
}

async function rename(ctx: RunContext): Promise<void> {
  const w = await begin(ctx);
  await ctx.wait(200);
  await ctx.hop(SALES[w.variant], "rename the seat column to place", { ms: 460, carry: "seat becomes place" });
  w.rename();
  await ctx.wait(500);
  await scanTicket(ctx, w);
}

export const runtime: BlueprintRuntime = {
  scenarios: { sell, scan, refund, "refund-scan": refundScan, rename },
  marks: (variant): Readonly<Record<string, string>> => (variant === "one" ? {} : { catalogue: SHOW }),
  view: (variant) => view(world(variant)),
};
