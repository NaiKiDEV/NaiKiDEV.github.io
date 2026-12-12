import type { RunContext } from "../kit/types";
import { HOLD_MINUTES, Order, PERFORMANCE, PRICE, TooManySeats, UniqueViolation, clock, list, plural, type OrderData, type SeatId } from "./domain";
import { DB, FAST, holders, request, respond, type Buyer, type Flow } from "./common";
import { UniqueIndex, VersionedTable } from "./store";



const INDEX = "ux_order_seats";
let orders = new VersionedTable<OrderData>();
let orderSeats = new UniqueIndex(INDEX);
let minute = 2;
let nextOrder = 1041;
let lastOrder: number | null = null;

function reset(): void {
  orders = new VersionedTable<OrderData>();
  orderSeats = new UniqueIndex(INDEX);
  minute = 2;
  nextOrder = 1041;
  lastOrder = null;
}
reset();

const key = (seat: SeatId | string): string => `${PERFORMANCE}:${seat}`;

function dbMark(): string {
  const entries = [...orderSeats.owners()].map(([k, o]): [string, number] => [k.split(":")[1]!, o]);
  return holders(entries);
}

function orderMark(): string {
  if (lastOrder === null) return "";
  const row = orders.load(String(lastOrder))!;
  const state = row.data.status === "awaiting payment" ? plural(row.data.seats.length, "seat") : row.data.status;
  return `version ${row.version}, ${state}`;
}

async function buy(ctx: RunContext, who: Buyer, wanted: readonly SeatId[]): Promise<number | null> {
  const id = nextOrder++;
  await request(ctx, who, `POST /orders  ${list(wanted)}`);
  await ctx.hop("c-api-order", `place order ${id}, ${list(wanted)}`, { ms: FAST });
  let order: Order;
  try {
    order = Order.place(id, PERFORMANCE, wanted, PRICE, minute);
  } catch (err) {
    if (!(err instanceof TooManySeats)) throw err;
    await ctx.hop("c-api-order", `${err.count} seats, limit 6`, { back: true, ms: FAST, tone: "fail" });
    await respond(ctx, who, "422 Unprocessable", "422, limit 6", "fail");
    return null;
  }
  order.pullEvents();
  await ctx.hop("c-api-order", `ok, total ${order.total}`, { back: true, ms: FAST });
  await ctx.hop("c-api-orepo", `add order ${id}`, { ms: FAST });
  await ctx.hop("c-orepo-db", `insert order and ${plural(wanted.length, "seat row")}`, { ms: DB });
  try {
    orderSeats.insertAll(wanted.map(key), id);
  } catch (err) {
    if (!(err instanceof UniqueViolation)) throw err;
    await ctx.hop("c-orepo-db", `unique violation ${err.index}`, { back: true, ms: DB, tone: "fail" });
    const seat = err.key.split(":")[1];
    await ctx.hop("c-api-orepo", `${seat} taken`, { back: true, ms: FAST, tone: "fail" });
    await respond(ctx, who, "409 Conflict", `409, ${seat} taken`, "fail");
    return null;
  }
  const v = orders.save(String(id), order.toData(), 0);
  lastOrder = id;
  ctx.mark("db", dbMark());
  ctx.mark("order", orderMark());
  await ctx.hop("c-orepo-db", `${plural(wanted.length + 1, "row")} inserted`, { back: true, ms: DB });
  await ctx.hop("c-api-orepo", `order ${id}, version ${v}`, { back: true, ms: FAST });
  await respond(ctx, who, "201 Created", `201, order ${id}`, "ok");
  return id;
}

async function addSeat(ctx: RunContext, who: Buyer, id: number, seat: SeatId): Promise<boolean> {
  await request(ctx, who, `POST /orders/${id}/seats  ${seat}`);
  await ctx.hop("c-api-orepo", `load order ${id}`, { ms: FAST, tone: "read" });
  await ctx.hop("c-orepo-db", `read order ${id} and its seats`, { ms: DB, tone: "read" });
  const row = orders.load(String(id))!;
  await ctx.hop("c-orepo-db", `version ${row.version}, ${plural(row.data.seats.length, "seat")}`, { back: true, ms: DB, tone: "read" });
  await ctx.hop("c-api-orepo", `order ${id}, version ${row.version}`, { back: true, ms: FAST, tone: "read" });
  const order = Order.fromData(row.data);
  await ctx.hop("c-api-order", `add ${seat}`, { ms: FAST });
  try {
    order.addSeat(seat, PRICE);
  } catch (err) {
    if (!(err instanceof TooManySeats)) throw err;
    await ctx.hop("c-api-order", `${err.count} seats, limit 6`, { back: true, ms: FAST, tone: "fail" });
    await respond(ctx, who, "422 Unprocessable", "422, limit 6", "fail");
    return false;
  }
  await ctx.hop("c-api-order", `ok, total ${order.total}`, { back: true, ms: FAST });
  await ctx.hop("c-api-orepo", `save, expects version ${row.version}`, { ms: FAST });
  await ctx.hop("c-orepo-db", `insert seat row ${seat}, update order`, { ms: DB });
  try {
    orderSeats.insertAll([key(seat)], id);
  } catch (err) {
    if (!(err instanceof UniqueViolation)) throw err;
    await ctx.hop("c-orepo-db", `unique violation ${err.index}`, { back: true, ms: DB, tone: "fail" });
    await respond(ctx, who, "409 Conflict", `409, ${seat} taken`, "fail");
    return false;
  }
  orders.save(String(id), order.toData(), row.version);
  ctx.mark("db", dbMark());
  ctx.mark("order", orderMark());
  await ctx.hop("c-orepo-db", "2 rows written", { back: true, ms: DB });
  await respond(ctx, who, "200 OK", `200, ${seat} added`, "ok");
  return true;
}

async function expire(ctx: RunContext): Promise<void> {
  const cutoff = minute - HOLD_MINUTES;
  await ctx.hop("c-job-orepo", `unpaid orders placed by ${clock(cutoff)}`, { ms: FAST, tone: "read" });
  await ctx.hop("c-orepo-db", "read orders awaiting payment", { ms: DB, tone: "read" });
  const due = orders.values().filter((o) => o.status === "awaiting payment" && o.placedAt <= cutoff);
  await ctx.hop("c-orepo-db", due.length ? due.map((o) => o.id).join(", ") : "0 rows", { back: true, ms: DB, tone: "read" });
  await ctx.hop("c-job-orepo", plural(due.length, "order"), { back: true, ms: FAST, tone: "read" });
  for (const data of due) {
    const version = orders.version(String(data.id));
    const order = Order.fromData(data);
    await ctx.hop("c-job-order", `expire at ${clock(minute)}`, { ms: FAST });
    order.expire(minute);
    order.pullEvents();
    await ctx.hop("c-job-order", order.status, { back: true, ms: FAST });
    await ctx.hop("c-job-orepo", `save, expects version ${version}`, { ms: FAST });
    await ctx.hop("c-orepo-db", `update order, delete ${plural(data.seats.length, "seat row")}`, { ms: DB });
    orders.save(String(data.id), order.toData(), version);
    const deleted = orderSeats.deleteOwner(data.id);
    ctx.mark("db", dbMark());
    ctx.mark("order", orderMark());
    await ctx.hop("c-orepo-db", plural(deleted + 1, "row"), { back: true, ms: DB, tone: "ok" });
    await ctx.hop("c-job-orepo", `version ${orders.version(String(data.id))}`, { back: true, ms: FAST, tone: "ok" });
  }
}

export const pragmatic: Flow = {
  reset,
  now: () => minute,
  advance: (m) => void (minute += m),
  buy,
  addSeat,
  expire,
  marks: () => ({ db: dbMark(), order: orderMark() }),
};
