import type { RunContext } from "../kit/types";
import { HOLD_MINUTES, MAX_SEATS, PRICE, clock, list, plural, seatIds, type SeatId } from "./domain";
import { DB, FAST, holders, request, respond, type Buyer, type Flow } from "./common";
import { RowLocks } from "./store";



interface OrderRow {
  seats: string[];
  placedAt: number;
  status: "awaiting payment" | "expired";
}

const seats = new Map<string, number | null>();
const orders = new Map<number, OrderRow>();
let locks = new RowLocks();
let minute = 2;
let nextOrder = 1041;

function reset(): void {
  seats.clear();
  for (const id of seatIds()) seats.set(id, null);
  orders.clear();
  locks = new RowLocks();
  minute = 2;
  nextOrder = 1041;
}
reset();

const summary = (): string => holders(seats);


async function lockRows(ctx: RunContext, owner: number, ids: readonly string[]): Promise<void> {
  for (const id of [...ids].sort()) {
    const by = locks.holder(id);
    if (by !== null && by !== owner) ctx.note(`${owner} waits for ${by} to release ${id}`, "read");
    await locks.acquire(id, owner);
  }
}

async function buy(ctx: RunContext, who: Buyer, wanted: readonly SeatId[]): Promise<number | null> {
  const id = nextOrder++;
  const ids = wanted.map(String);
  await request(ctx, who, `POST /orders  ${list(wanted)}`);
  await ctx.hop("c-api-buy", `buy ${list(wanted)}`, { ms: FAST });
  if (ids.length > MAX_SEATS) {
    await ctx.hop("c-api-buy", `${ids.length} seats, limit ${MAX_SEATS}`, { back: true, ms: FAST, tone: "fail" });
    await respond(ctx, who, "422 Unprocessable", `422, limit ${MAX_SEATS}`, "fail");
    return null;
  }
  await ctx.hop("c-buy-db", `lock and read ${list(wanted)}`, { ms: DB });
  await lockRows(ctx, id, ids);
  const taken = ids.find((s) => seats.get(s) !== null);
  if (taken) {
    await ctx.hop("c-buy-db", `${taken} held by ${seats.get(taken)}`, { back: true, ms: DB, tone: "read" });
    await ctx.hop("c-buy-db", "roll back", { ms: DB, tone: "fail" });
    locks.releaseAll(id);
    await ctx.hop("c-api-buy", `${taken} taken`, { back: true, ms: FAST, tone: "fail" });
    await respond(ctx, who, "409 Conflict", `409, ${taken} taken`, "fail");
    return null;
  }
  await ctx.hop("c-buy-db", `${list(wanted)} free`, { back: true, ms: DB, tone: "read" });
  await ctx.hop("c-buy-db", `insert order ${id}, update ${ids.length === 1 ? ids[0] : plural(ids.length, "seat")}, commit`, { ms: DB });
  orders.set(id, { seats: ids, placedAt: minute, status: "awaiting payment" });
  for (const s of ids) seats.set(s, id);
  locks.releaseAll(id);
  ctx.mark("db", summary());
  await ctx.hop("c-buy-db", "committed", { back: true, ms: DB });
  await ctx.hop("c-api-buy", `order ${id}, ${PRICE.times(ids.length)}`, { back: true, ms: FAST });
  await respond(ctx, who, "201 Created", `201, order ${id}`, "ok");
  return id;
}

async function addSeat(ctx: RunContext, who: Buyer, order: number, seat: SeatId): Promise<boolean> {
  const s = String(seat);
  await request(ctx, who, `POST /orders/${order}/seats  ${s}`);
  await ctx.hop("c-api-add", `add ${s} to ${order}`, { ms: FAST });
  await ctx.hop("c-add-db", `count seats of ${order}`, { ms: DB, tone: "read" });
  const count = [...seats.values()].filter((o) => o === order).length;
  await ctx.hop("c-add-db", plural(count, "seat"), { back: true, ms: DB, tone: "read" });
  if (count + 1 > MAX_SEATS) {
    await ctx.hop("c-add-db", "roll back", { ms: DB, tone: "fail" });
    await ctx.hop("c-api-add", `${count + 1} seats, limit ${MAX_SEATS}`, { back: true, ms: FAST, tone: "fail" });
    await respond(ctx, who, "422 Unprocessable", `422, limit ${MAX_SEATS}`, "fail");
    return false;
  }
  await ctx.hop("c-add-db", `lock and read ${s}`, { ms: DB });
  await lockRows(ctx, order, [s]);
  const by = seats.get(s) ?? null;
  if (by !== null && by !== order) {
    await ctx.hop("c-add-db", `${s} held by ${by}, roll back`, { back: true, ms: DB, tone: "fail" });
    locks.releaseAll(order);
    await respond(ctx, who, "409 Conflict", `409, ${s} taken`, "fail");
    return false;
  }
  seats.set(s, order);
  orders.get(order)?.seats.push(s);
  locks.releaseAll(order);
  ctx.mark("db", summary());
  await ctx.hop("c-add-db", `update ${s}, commit`, { back: true, ms: DB });
  await respond(ctx, who, "200 OK", `200, ${count + 1} seats`, "ok");
  return true;
}

async function expire(ctx: RunContext): Promise<void> {
  const cutoff = minute - HOLD_MINUTES;
  await ctx.hop("c-job-db", `free seats unpaid since ${clock(cutoff)}`, { ms: 300 });
  let released = 0;
  for (const [id, o] of orders) {
    if (o.status !== "awaiting payment" || o.placedAt > cutoff) continue;
    o.status = "expired";
    for (const s of o.seats) {
      if (seats.get(s) === id) {
        seats.set(s, null);
        released += 1;
      }
    }
  }
  ctx.mark("db", summary());
  await ctx.hop("c-job-db", `${plural(released, "seat")} released`, { back: true, ms: 300, tone: "ok" });
}

export const script: Flow = {
  reset,
  now: () => minute,
  advance: (m) => void (minute += m),
  buy,
  addSeat,
  expire,
  marks: () => ({ db: summary() }),
};
