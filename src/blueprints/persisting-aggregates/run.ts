import type { BlueprintRuntime, RunContext, Tone } from "../kit/types";
import { Money, ORDER, Order, PERFORMANCE, PRICE, PaymentMismatch, SeatId, plural } from "./domain";
import { VersionConflict } from "./db";
import { FAST, READ, WRITE, session, type OrderStore, type Session } from "./common";
import { MappedStore } from "./mapped";
import { RecordStore } from "./records";
import { DocumentStore } from "./document";

const create: Readonly<Record<string, () => OrderStore>> = {
  mapped: () => new MappedStore(),
  records: () => new RecordStore(),
  document: () => new DocumentStore(),
};

const MARKED = ["client", "psp", "order", "t-orders", "t-tickets", "t-fees"];

function seeded(variant: string): OrderStore {
  const store = create[variant]!();
  store.seed(Order.place(ORDER, PERFORMANCE, [SeatId.parse("B7"), SeatId.parse("B8")], PRICE));
  return store;
}

const stores: Record<string, OrderStore> = {};

function storeFor(variant: string): OrderStore {
  stores[variant] ??= seeded(variant);
  return stores[variant]!;
}

function start(ctx: RunContext, empty = false): OrderStore {
  const store = empty ? create[ctx.variant]!() : seeded(ctx.variant);
  stores[ctx.variant] = store;
  const marks = store.marks();
  for (const id of MARKED) ctx.mark(id, marks[id] ?? "");
  return store;
}

type Caller = "client" | "psp";
const entry = (who: Caller): string => (who === "client" ? "c-client-api" : "c-psp-api");

async function ask(ctx: RunContext, who: Caller, label: string, tone: Tone): Promise<void> {
  await ctx.hop(entry(who), label, { ms: 240, tone });
}

async function answer(ctx: RunContext, who: Caller, status: string, mark: string, tone: Tone): Promise<void> {
  await ctx.hop(entry(who), status, { back: true, ms: 240, tone });
  ctx.mark(who, mark, tone);
}

async function get(ctx: RunContext, store: OrderStore, s: Session): Promise<Order> {
  await ctx.hop("c-api-port", "load the order", { ms: FAST, tone: READ });
  await ctx.hop("c-port-repo", "load the order", { ms: FAST, tone: READ });
  const order = await store.load(ctx, s, ORDER);
  await ctx.hop("c-port-repo", "Order", { back: true, ms: FAST, tone: READ });
  await ctx.hop("c-api-port", `Order, total ${order.state.total}`, { back: true, ms: FAST, tone: READ });
  return order;
}

async function put(ctx: RunContext, store: OrderStore, s: Session, order: Order): Promise<number> {
  await ctx.hop("c-api-port", "save the order", { ms: FAST, tone: WRITE });
  await ctx.hop("c-port-repo", "save the order", { ms: FAST, tone: WRITE });
  let version: number;
  try {
    version = await store.save(ctx, s, order);
  } catch (err) {
    if (!(err instanceof VersionConflict)) throw err;
    await ctx.hop("c-port-repo", "version conflict", { back: true, ms: FAST, tone: "fail" });
    await ctx.hop("c-api-port", `version conflict, loaded at version ${err.expected}`, { back: true, ms: FAST, tone: "fail" });
    throw err;
  }
  await ctx.hop("c-port-repo", `saved at version ${version}`, { back: true, ms: FAST, tone: WRITE });
  await ctx.hop("c-api-port", `saved at version ${version}`, { back: true, ms: FAST, tone: WRITE });
  return version;
}

function describe(order: Order): string {
  const state = order.state;
  return `${plural(state.tickets.length, "ticket")}, total ${state.total}`;
}

async function place(ctx: RunContext): Promise<void> {
  const store = start(ctx, true);
  const seats = [SeatId.parse("B7"), SeatId.parse("B8")];
  await ask(ctx, "client", `place order: ${seats.join(", ")}`, WRITE);
  await ctx.hop("c-api-order", "place the order", { ms: FAST, tone: WRITE });
  const order = Order.place(ORDER, PERFORMANCE, seats, PRICE);
  ctx.mark("order", describe(order));
  await ctx.hop("c-api-order", `${describe(order)}, ${plural(order.state.fees.length, "fee")}`, { back: true, ms: FAST, tone: WRITE });
  await put(ctx, store, session(), order);
  await answer(ctx, "client", "201 Created", `201, order ${ORDER}`, "ok");
}

async function load(ctx: RunContext): Promise<void> {
  const store = start(ctx);
  await ask(ctx, "client", `open order ${ORDER}`, READ);
  const order = await get(ctx, store, session());
  ctx.mark("order", describe(order), READ);
  await answer(ctx, "client", "200 OK", `200, total ${order.state.total}`, "ok");
}

async function concession(ctx: RunContext): Promise<void> {
  const store = start(ctx);
  const s = session();
  await ask(ctx, "client", "concession for B8", WRITE);
  const order = await get(ctx, store, s);
  await ctx.hop("c-api-order", "concession for B8", { ms: FAST, tone: WRITE });
  const before = order.state.tickets.find((t) => String(t.seat) === "B8")!.price;
  const ticket = order.makeConcession(SeatId.parse("B8"));
  ctx.mark("order", describe(order));
  await ctx.hop("c-api-order", `ticket ${ticket.number}: ${before} replaced by ${ticket.price}`, { back: true, ms: FAST, tone: WRITE });
  await put(ctx, store, s, order);
  await answer(ctx, "client", "200 OK", `200, total ${order.state.total}`, "ok");
}

async function removeSeat(ctx: RunContext, store: OrderStore, s: Session): Promise<Order> {
  await ask(ctx, "client", "remove B8", WRITE);
  const order = await get(ctx, store, s);
  await ctx.hop("c-api-order", "remove B8", { ms: FAST, tone: WRITE });
  const ticket = order.removeSeat(SeatId.parse("B8"));
  ctx.mark("order", describe(order));
  await ctx.hop("c-api-order", `ticket ${ticket.number} and one fee removed, total ${order.state.total}`, { back: true, ms: FAST, tone: WRITE });
  await put(ctx, store, s, order);
  await answer(ctx, "client", "200 OK", `200, total ${order.state.total}`, "ok");
  return order;
}

async function remove(ctx: RunContext): Promise<void> {
  const store = start(ctx);
  await removeSeat(ctx, store, session());
}

function quiet(ctx: RunContext): RunContext {
  return {
    variant: ctx.variant,
    signal: ctx.signal,
    hop: async () => {},
    note: () => {},
    mark: () => {},
    wait: (ms) => ctx.wait(ms),
  };
}

async function pay(ctx: RunContext, store: OrderStore, amount: string): Promise<void> {
  await ask(ctx, "psp", `payment of ${amount} for order ${ORDER}`, WRITE);
  const s = session();
  const order = await get(ctx, store, s);
  await ctx.hop("c-api-order", `record a payment of ${amount}`, { ms: FAST, tone: WRITE });
  order.pay(Money.of(amount));
  await ctx.hop("c-api-order", "paid", { back: true, ms: FAST, tone: WRITE });
  try {
    await put(ctx, store, s, order);
    await answer(ctx, "psp", "200 OK", "200, paid", "ok");
    return;
  } catch (err) {
    if (!(err instanceof VersionConflict)) throw err;
  }
  const again = session();
  const fresh = await store.load(quiet(ctx), again, ORDER);
  try {
    fresh.pay(Money.of(amount));
  } catch (err) {
    if (!(err instanceof PaymentMismatch)) throw err;
    ctx.note(`loaded again at version ${again.version}, total ${err.total}, payment refused`, "fail");
    await answer(ctx, "psp", "422 Unprocessable", `422, total is ${err.total}`, "fail");
    return;
  }
  await put(ctx, store, again, fresh);
  await answer(ctx, "psp", "200 OK", "200, paid", "ok");
}

async function race(ctx: RunContext): Promise<void> {
  const store = start(ctx);
  await Promise.all([removeSeat(ctx, store, session()), ctx.wait(140).then(() => pay(ctx, store, "95.00"))]);
}

export const runtime: BlueprintRuntime = {
  scenarios: { save: place, load, concession, remove, race },
  marks: (variant) => (create[variant] ? storeFor(variant).marks() : {}),
};
