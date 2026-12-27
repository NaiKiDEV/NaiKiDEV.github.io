import type { BlueprintRuntime, RunContext, Tone } from "../kit/types";
import { CALL, READ, WEB, WRITE, type OrderStore } from "./common";
import { VersionConflict } from "./db";
import { Session, type Who } from "./desk";
import { DocumentStore } from "./document";
import { BrokenOrder, Money, ORDER, Order, PERFORMANCE, PRICE, PaymentMismatch, SeatId, plural } from "./domain";
import { MappedStore } from "./mapped";
import { RecordStore } from "./records";
import { view } from "./view";

const create: Readonly<Record<string, () => OrderStore>> = {
  mapped: () => new MappedStore(),
  records: () => new RecordStore(),
  document: () => new DocumentStore(),
};

const HISTORY = ["client", "psp", "order", "t-orders", "t-tickets", "t-fees"];
const LAG = 700;
const B8 = SeatId.parse("B8");
const SEATS = [SeatId.parse("B7"), B8];

function seeded(variant: string): OrderStore {
  const store = create[variant]!();
  store.seed(Order.place(ORDER, PERFORMANCE, SEATS, PRICE));
  return store;
}

const stores: Record<string, OrderStore> = {};

function atRest(variant: string): OrderStore {
  const store = seeded(variant);
  const { shown } = store.desk;
  shown.order = Order.place(ORDER, PERFORMANCE, SEATS, PRICE);
  shown.loaded = shown.order.state;
  shown.version = 1;
  shown.rules = variant === "mapped" ? "skipped" : "checked";
  return store;
}

function start(ctx: RunContext, empty = false): OrderStore {
  const store = empty ? create[ctx.variant]!() : seeded(ctx.variant);
  stores[ctx.variant] = store;
  for (const id of HISTORY) ctx.mark(id, "");
  return store;
}

const entry = (who: Who): string => (who === "client" ? "c-client-api" : "c-psp-api");

async function ask(ctx: RunContext, store: OrderStore, who: Who, text: string, tone: Tone): Promise<void> {
  store.desk.asks.set(who, { text, tone: "strong" });
  await ctx.hop(entry(who), text, { ms: WEB, tone, carry: text });
}

async function answer(ctx: RunContext, store: OrderStore, who: Who, status: string, text: string, tone: Tone): Promise<void> {
  await ctx.hop(entry(who), `${status}, ${text}`, { back: true, ms: WEB, tone, carry: status });
  store.desk.asks.set(who, { text, tone });
  ctx.mark(who, status.slice(0, 3), tone);
}

const describe = ({ state }: Order): string => `${plural(state.tickets.length, "ticket")}, ${state.total}`;

async function get(ctx: RunContext, store: OrderStore, s: Session): Promise<Order> {
  await ctx.hop("c-api-port", "load the order", { ms: CALL, tone: READ, carry: `load ${ORDER}` });
  await ctx.hop("c-port-repo", "load the order", { ms: CALL, tone: READ, carry: `load ${ORDER}` });
  let order: Order;
  try {
    order = await store.load(ctx, s, ORDER);
  } catch (err) {
    if (!(err instanceof BrokenOrder)) throw err;
    await ctx.hop("c-port-repo", err.message, { back: true, ms: CALL, tone: "fail", carry: "order refused" });
    await ctx.hop("c-api-port", err.message, { back: true, ms: CALL, tone: "fail", carry: "order refused" });
    store.desk.holds.set(s.who, { text: "no order", tone: "fail" });
    throw err;
  }
  await ctx.hop("c-port-repo", "Order", { back: true, ms: CALL, tone: READ, carry: "Order" });
  await ctx.hop("c-api-port", `Order, total ${order.state.total}`, { back: true, ms: CALL, tone: READ, carry: "Order" });
  store.desk.holds.set(s.who, { text: describe(order), tone: "strong" });
  return order;
}

async function put(ctx: RunContext, store: OrderStore, s: Session, order: Order): Promise<number> {
  await ctx.hop("c-api-port", "save the order", { ms: CALL, tone: WRITE, carry: "save Order" });
  await ctx.hop("c-port-repo", "save the order", { ms: CALL, tone: WRITE, carry: "save Order" });
  let version: number;
  try {
    version = await store.save(ctx, s, order);
  } catch (err) {
    if (!(err instanceof VersionConflict)) throw err;
    await ctx.hop("c-port-repo", "version conflict", { back: true, ms: CALL, tone: "fail", carry: "version conflict" });
    await ctx.hop("c-api-port", `version conflict, loaded at version ${err.expected}`, { back: true, ms: CALL, tone: "fail", carry: "version conflict" });
    throw err;
  }
  await ctx.hop("c-port-repo", `saved at version ${version}`, { back: true, ms: CALL, tone: WRITE, carry: `version ${version}` });
  await ctx.hop("c-api-port", `saved at version ${version}`, { back: true, ms: CALL, tone: WRITE, carry: `version ${version}` });
  return version;
}

async function change(ctx: RunContext, store: OrderStore, who: Who, order: Order, text: string, apply: () => void): Promise<void> {
  await ctx.hop("c-api-order", text, { ms: CALL, tone: WRITE, carry: text });
  apply();
  store.desk.holds.set(who, { text: describe(order), tone: "write" });
  await ctx.hop("c-api-order", describe(order), { back: true, ms: CALL, tone: WRITE, carry: `total ${order.state.total}` });
}

async function place(ctx: RunContext): Promise<void> {
  const store = start(ctx, true);
  const s = store.desk.shown;
  await ask(ctx, store, "client", `place order ${SEATS.join(", ")}`, WRITE);
  await ctx.hop("c-api-order", "place the order", { ms: CALL, tone: WRITE, carry: "place order" });
  const order = Order.place(ORDER, PERFORMANCE, SEATS, PRICE);
  s.order = order;
  s.rules = "checked";
  store.desk.holds.set("client", { text: describe(order), tone: "write" });
  await ctx.hop("c-api-order", describe(order), { back: true, ms: CALL, tone: WRITE, carry: "Order" });
  await put(ctx, store, s, order);
  await answer(ctx, store, "client", "201 Created", `order ${ORDER}`, "ok");
}

async function load(ctx: RunContext): Promise<void> {
  const store = start(ctx);
  await ask(ctx, store, "client", `open order ${ORDER}`, READ);
  const order = await get(ctx, store, store.desk.shown);
  await answer(ctx, store, "client", "200 OK", `total ${order.state.total}`, "ok");
}

async function damaged(ctx: RunContext): Promise<void> {
  const store = start(ctx);
  store.damage("90.00");
  ctx.mark("t-orders", "edited by hand", "fail");
  await ask(ctx, store, "client", `open order ${ORDER}`, READ);
  try {
    const order = await get(ctx, store, store.desk.shown);
    await answer(ctx, store, "client", "200 OK", `total ${order.state.total}`, "ok");
  } catch (err) {
    if (!(err instanceof BrokenOrder)) throw err;
    await answer(ctx, store, "client", "500 Error", "order not loaded", "fail");
  }
}

async function concession(ctx: RunContext): Promise<void> {
  const store = start(ctx);
  const s = store.desk.shown;
  await ask(ctx, store, "client", "concession for B8", WRITE);
  const order = await get(ctx, store, s);
  await change(ctx, store, "client", order, "concession for B8", () => order.makeConcession(B8));
  await put(ctx, store, s, order);
  await answer(ctx, store, "client", "200 OK", `total ${order.state.total}`, "ok");
}

async function removeSeat(ctx: RunContext, store: OrderStore): Promise<void> {
  const s = store.desk.shown;
  await ask(ctx, store, "client", "remove B8", WRITE);
  const order = await get(ctx, store, s);
  await change(ctx, store, "client", order, "remove B8", () => order.removeSeat(B8));
  await put(ctx, store, s, order);
  await answer(ctx, store, "client", "200 OK", `total ${order.state.total}`, "ok");
}

async function pay(ctx: RunContext, store: OrderStore, amount: string): Promise<void> {
  await ask(ctx, store, "psp", `paid ${amount}`, WRITE);
  const s = new Session("psp");
  const order = await get(ctx, store, s);
  await change(ctx, store, "psp", order, `paid ${amount}`, () => order.pay(Money.of(amount)));
  store.desk.holds.set("psp", { text: `paid, ${amount}`, tone: "write" });
  try {
    await put(ctx, store, s, order);
    await answer(ctx, store, "psp", "200 OK", "payment recorded", "ok");
    return;
  } catch (err) {
    if (!(err instanceof VersionConflict)) throw err;
  }
  const again = new Session("psp");
  store.desk.shown = again;
  ctx.mark("order", "provider's copy");
  const fresh = await get(ctx, store, again);
  try {
    await change(ctx, store, "psp", fresh, `paid ${amount}`, () => fresh.pay(Money.of(amount)));
  } catch (err) {
    if (!(err instanceof PaymentMismatch)) throw err;
    store.desk.end(again, "not saved", "muted");
    store.desk.holds.set("psp", { text: `total is ${err.total}`, tone: "fail" });
    await ctx.hop("c-api-order", err.message, { back: true, ms: CALL, tone: "fail", carry: `total is ${err.total}` });
    await answer(ctx, store, "psp", "422 Refused", `refused, total is ${err.total}`, "fail");
  }
}

async function removed(ctx: RunContext): Promise<void> {
  await removeSeat(ctx, start(ctx));
}

async function race(ctx: RunContext): Promise<void> {
  const store = start(ctx);
  ctx.mark("order", "app's copy");
  await Promise.all([removeSeat(ctx, store), ctx.wait(LAG).then(() => pay(ctx, store, "95.00"))]);
}

export const runtime: BlueprintRuntime = {
  scenarios: { save: place, load, concession, remove: removed, race, damaged },
  view: (variant) => (create[variant] ? view(variant, (stores[variant] ??= atRest(variant))) : {}),
};
