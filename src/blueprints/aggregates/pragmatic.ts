import type { RunContext } from "../kit/types";
import { FIRST_ORDER, HOLD_MINUTES, MAX_SEATS, Order, PERFORMANCE, PRICE, TooManySeats, UniqueViolation, clock, list, plural, type OrderData, type SeatId } from "./domain";
import { CALL, DB, grouped, letter, request, respond, type Flow } from "./common";
import { EMPTY, Room, plan, type Buyer, type Work } from "./room";
import { EARLIER_ORDERS, SEATS, SOLD } from "./seed";
import type { IndexState } from "./index-view";
import { describe } from "./small";
import { UniqueIndex, VersionedTable } from "./store";

const INDEX = "ux_order_seats";
const LOOKUP = 260;

let orders = new VersionedTable<OrderData>();
let orderSeats = new UniqueIndex(INDEX);
let room = new Room();
let refused: IndexState["refused"] = null;

const key = (seat: SeatId | string): string => `${PERFORMANCE}:${seat}`;

function reset(): void {
  room = new Room();
  refused = null;
  orders = new VersionedTable<OrderData>();
  orderSeats = new UniqueIndex(INDEX);
  for (const [seat, order] of SOLD) orderSeats.insertAll([key(seat)], order);
  for (const o of EARLIER_ORDERS) {
    orders.seed(String(o.id), { id: o.id, performance: PERFORMANCE, seats: [...o.seats], total: PRICE.cents * o.seats.length, status: "paid", placedAt: o.placedAt }, 2);
  }
}
reset();

const holderOf = (seat: string): number | null => orderSeats.owner(key(seat));
const marks = (): Record<string, string> => ({ db: `${plural(SEATS.filter((s) => holderOf(s) !== null).length, "seat row")}` });

export function indexAround(shown: number): IndexState {
  const keys = SEATS.filter((s) => holderOf(s) !== null);
  const at = SEATS.indexOf([...room.touched][0] ?? "B7");
  const before = keys.filter((s) => SEATS.indexOf(s) < at).length;
  const from = Math.max(0, before - 1);
  const entries = keys.slice(from, from + shown).map((seat) => ({ seat, order: holderOf(seat)!, fresh: holderOf(seat)! >= FIRST_ORDER }));
  return { entries, refused };
}

async function insertSeats(ctx: RunContext, work: Work, seats: readonly SeatId[], order: number): Promise<UniqueViolation | null> {
  await ctx.hop("c-db-index", `add ${list(seats)} to the index`, { ms: LOOKUP, carry: work.say(`add ${list(seats)}`) });
  try {
    orderSeats.insertAll(seats.map(key), order);
  } catch (err) {
    if (!(err instanceof UniqueViolation)) throw err;
    const seat = err.key.split(":")[1]!;
    refused = { seat, order };
    work.check("index", "once", "fail", `held by ${orderSeats.owner(err.key)}`);
    ctx.mark("index", `${seat} is there already`, "fail");
    await ctx.hop("c-db-index", `${seat} is in the index already`, { back: true, ms: LOOKUP, tone: "fail", carry: work.say("already there") });
    return err;
  }
  work.check("index", "once", "pass", seats.length === 1 ? "is free" : "all free");
  await ctx.hop("c-db-index", "added", { back: true, ms: LOOKUP, carry: work.say("added") });
  return null;
}

async function buy(ctx: RunContext, who: Buyer, wanted: readonly SeatId[]): Promise<number | null> {
  const id = room.newOrder();
  const names = wanted.map(String);
  const work = room.begin(letter(who), `${letter(who)}, order ${id}`, names);
  await request(ctx, room, who, `POST /orders  ${list(wanted)}`, names);
  await ctx.hop("c-api-order", `place order ${id}, ${list(wanted)}`, { ms: CALL, carry: work.say(`order ${list(wanted)}`) });
  let order: Order;
  try {
    order = Order.place(id, PERFORMANCE, wanted, PRICE, room.minute);
  } catch (err) {
    if (!(err instanceof TooManySeats)) throw err;
    work.check("order", "six", "fail", `${err.count} of ${MAX_SEATS}`);
    await ctx.hop("c-api-order", `${err.count} seats, limit ${MAX_SEATS}`, { back: true, ms: CALL, tone: "fail" });
    await respond(ctx, room, who, "422 Refused", `at most ${plural(MAX_SEATS, "seat")}`, "fail");
    return null;
  }
  order.pullEvents();
  work.order = describe(order);
  work.check("order", "six", "pass", `${order.seats.length} of ${MAX_SEATS}`);
  work.check("order", "pay", "open", `due ${clock(room.minute + HOLD_MINUTES)}`);
  work.load(EMPTY, "none", "none");
  work.mark(names, "+");
  await ctx.hop("c-api-order", `ok, total ${order.total}`, { back: true, ms: CALL, carry: work.say(`total ${order.total}`) });
  await ctx.hop("c-api-orepo", `add order ${id}`, { ms: CALL, carry: work.say("save order") });
  await ctx.hop("c-orepo-db", `insert order and ${plural(wanted.length, "seat row")}`, { ms: DB, carry: work.say(`insert ${plural(wanted.length + 1, "row")}`) });
  const violation = await insertSeats(ctx, work, wanted, id);
  if (violation) {
    const seat = violation.key.split(":")[1]!;
    work.mark([seat], "x");
    work.end("rolled back", "fail");
    work.dropped = true;
    ctx.mark("db", work.say("rolled back"), "fail");
    await ctx.hop("c-orepo-db", `unique violation ${violation.index}`, { back: true, ms: DB, tone: "fail", carry: work.say("unique violation") });
    await ctx.hop("c-api-orepo", `${seat} taken`, { back: true, ms: CALL, tone: "fail", carry: work.say(`${seat} is taken`) });
    await respond(ctx, room, who, "409 Conflict", `${seat} is taken`, "fail");
    return null;
  }
  const v = orders.save(String(id), order.toData(), 0);
  work.end(plural(wanted.length + 1, "row"), "write");
  ctx.mark("db", marks().db!);
  await ctx.hop("c-orepo-db", `${plural(wanted.length + 1, "row")} inserted`, { back: true, ms: DB, carry: work.say("committed") });
  await ctx.hop("c-api-orepo", `order ${id}, version ${v}`, { back: true, ms: CALL, carry: work.say("saved") });
  await respond(ctx, room, who, "201 Created", `order ${id}`, "ok");
  return id;
}

async function loadOrder(ctx: RunContext, work: Work, id: number): Promise<{ order: Order; version: number }> {
  await ctx.hop("c-api-orepo", `load order ${id}`, { ms: CALL, tone: "read", carry: `load order ${id}` });
  await ctx.hop("c-orepo-db", `read order ${id} and its seats`, { ms: DB, tone: "read", carry: `read order ${id}` });
  const row = orders.load(String(id))!;
  await ctx.hop("c-orepo-db", `version ${row.version}, ${plural(row.data.seats.length, "seat")}`, { back: true, ms: DB, tone: "read", carry: `${plural(row.data.seats.length + 1, "row")}, version ${row.version}` });
  const order = Order.fromData(row.data);
  work.order = describe(order);
  const mine = new Set(row.data.seats);
  work.load(
    plan((s) => (mine.has(s) ? "#" : "-")),
    "seats",
    String(row.version),
  );
  await ctx.hop("c-api-orepo", `order ${id}, version ${row.version}`, { back: true, ms: CALL, tone: "read", carry: `version ${row.version}` });
  return { order, version: row.version };
}

async function addSeat(ctx: RunContext, who: Buyer, id: number, seat: SeatId): Promise<boolean> {
  const work = room.begin(letter(who), `${letter(who)} adds ${seat}`, [String(seat)]);
  await request(ctx, room, who, `POST /orders/${id}/seats  ${seat}`, [String(seat)]);
  const { order, version } = await loadOrder(ctx, work, id);
  await ctx.hop("c-api-order", `add ${seat}`, { ms: CALL, carry: `add ${seat}` });
  try {
    order.addSeat(seat, PRICE);
  } catch (err) {
    if (!(err instanceof TooManySeats)) throw err;
    work.mark([String(seat)], "x");
    work.check("order", "six", "fail", `${err.count} of ${MAX_SEATS}`);
    work.end("not saved", "muted");
    ctx.mark("order", `${seat} not added`, "fail");
    await ctx.hop("c-api-order", `${err.count} seats, limit ${MAX_SEATS}`, { back: true, ms: CALL, tone: "fail", carry: "over the limit" });
    await respond(ctx, room, who, "422 Refused", `at most ${plural(MAX_SEATS, "seat")}`, "fail");
    return false;
  }
  work.order = describe(order);
  work.mark([String(seat)], "+");
  work.check("order", "six", "pass", `${order.seats.length} of ${MAX_SEATS}`);
  await ctx.hop("c-api-order", `ok, total ${order.total}`, { back: true, ms: CALL, carry: `total ${order.total}` });
  await ctx.hop("c-api-orepo", `save, expects version ${version}`, { ms: CALL, carry: "save order" });
  await ctx.hop("c-orepo-db", `insert seat row ${seat}, update order`, { ms: DB, carry: "2 rows, commit" });
  const violation = await insertSeats(ctx, work, [seat], id);
  if (violation) {
    work.end("rolled back", "fail");
    await ctx.hop("c-orepo-db", `unique violation ${violation.index}`, { back: true, ms: DB, tone: "fail", carry: "unique violation" });
    await respond(ctx, room, who, "409 Conflict", `${seat} is taken`, "fail");
    return false;
  }
  const next = orders.save(String(id), order.toData(), version);
  work.end(String(next), "write");
  ctx.mark("db", marks().db!);
  await ctx.hop("c-orepo-db", "2 rows written", { back: true, ms: DB, carry: `now version ${next}` });
  await respond(ctx, room, who, "200 OK", `${seat} added`, "ok");
  return true;
}

async function expire(ctx: RunContext): Promise<void> {
  const cutoff = room.minute - HOLD_MINUTES;
  await ctx.hop("c-job-api", `expire unpaid orders, ${clock(room.minute)}`, { ms: CALL, tone: "event", carry: "expire unpaid" });
  const due = orders.values().filter((o) => o.status === "awaiting payment" && o.placedAt <= cutoff);
  for (const { id } of due) {
    const work = room.begin("Job", "Expiry job", []);
    const { order, version } = await loadOrder(ctx, work, id);
    await ctx.hop("c-api-order", `expire at ${clock(room.minute)}`, { ms: CALL, tone: "event", carry: `unpaid at ${clock(room.minute)}` });
    order.expire(room.minute);
    order.pullEvents();
    work.order = describe(order);
    work.mark(order.seats.map(String), "o");
    work.check("order", "pay", "pass", "expired");
    await ctx.hop("c-api-order", order.status, { back: true, ms: CALL, tone: "event", carry: order.status });
    await ctx.hop("c-api-orepo", `save, expects version ${version}`, { ms: CALL, carry: "save order" });
    const count = plural(order.seats.length, "seat row");
    await ctx.hop("c-orepo-db", `update order, delete ${count}`, { ms: DB, carry: `delete ${count}` });
    const next = orders.save(String(id), order.toData(), version);
    orderSeats.deleteOwner(id);
    work.end(String(next), "write");
    ctx.mark("db", marks().db!);
    await ctx.hop("c-orepo-db", `${plural(order.seats.length + 1, "row")} written`, { back: true, ms: DB, carry: `now version ${next}` });
    await ctx.hop("c-api-orepo", `version ${next}`, { back: true, ms: CALL, tone: "ok", carry: "saved" });
  }
  await ctx.hop("c-job-api", "done", { back: true, ms: CALL, tone: "ok" });
}

export const pragmatic: Flow = {
  lag: 500,
  reset,
  room: () => room,
  advance: (m) => void (room.minute += m),
  buy,
  addSeat,
  expire,
  marks,
  stored: () => ({
    hall: plan((s) => {
      const o = holderOf(s);
      return o === null ? "-" : o >= FIRST_ORDER ? "+" : "#";
    }),
    bound: "none",
    touched: grouped(room.touched, holderOf),
    orders: orders.values().slice(-3).map((o) => ({ id: o.id, seats: o.seats, status: o.status === "awaiting payment" ? "unpaid" : o.status, version: orders.version(String(o.id)) })),
  }),
};
