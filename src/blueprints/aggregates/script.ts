import type { RunContext } from "../kit/types";
import { FIRST_ORDER, HOLD_MINUTES, MAX_SEATS, PRICE, clock, list, plural, type SeatId } from "./domain";
import { CALL, DB, grouped, letter, request, respond, type Flow } from "./common";
import { Room, plan, type Buyer, type Work } from "./room";
import { EARLIER_ORDERS, SEATS, SOLD } from "./seed";
import { RowLocks, type LockEntry } from "./store";

interface OrderRow {
  seats: string[];
  placedAt: number;
  status: "unpaid" | "paid" | "expired";
}

const THINK = 420;

const seats = new Map<string, number | null>();
const orders = new Map<number, OrderRow>();
let locks = new RowLocks();
let room = new Room();

function reset(): void {
  room = new Room();
  locks = new RowLocks();
  seats.clear();
  orders.clear();
  for (const id of SEATS) seats.set(id, SOLD.get(id) ?? null);
  for (const o of EARLIER_ORDERS) orders.set(o.id, { seats: [...o.seats], placedAt: o.placedAt, status: "paid" });
}
reset();

const marks = (): Record<string, string> => ({ db: `${[...seats.values()].filter((o) => o !== null).length} of ${SEATS.length} taken` });
const status = (s: string): string => (seats.get(s) === null ? "is free" : `held by ${seats.get(s)}`);

export const lockLog = (): readonly LockEntry[] => locks.log;

async function lockRows(work: Work, owner: number, ids: readonly string[]): Promise<boolean> {
  let waited = false;
  for (const id of [...ids].sort()) {
    const waits = locks.holder(id) !== null && locks.holder(id) !== owner;
    if (waits) {
      waited = true;
      work.title = `${work.tag} waits for ${id}`;
      work.check("buy", "once", "open", "waits");
    }
    await locks.acquire(id, owner);
  }
  return waited;
}

const readRows = (work: Work, ids: readonly string[], read: string): void => {
  const wanted = new Set(ids);
  work.load(
    plan((s) => (!wanted.has(s) ? "-" : seats.get(s) === null ? "." : "#")),
    "none",
    read,
  );
};

async function buy(ctx: RunContext, who: Buyer, wanted: readonly SeatId[]): Promise<number | null> {
  const id = room.newOrder();
  const ids = wanted.map(String);
  const title = `${letter(who)}, order ${id}`;
  const work = room.begin(letter(who), title, ids);
  await request(ctx, room, who, `POST /orders  ${list(wanted)}`, ids);
  await ctx.hop("c-api-buy", `buy ${list(wanted)}`, { ms: CALL, carry: work.say(`buy ${list(wanted)}`) });
  if (ids.length > MAX_SEATS) {
    work.check("buy", "six", "fail", `${ids.length} of ${MAX_SEATS}`);
    await ctx.hop("c-api-buy", `${ids.length} seats, limit ${MAX_SEATS}`, { back: true, ms: CALL, tone: "fail" });
    await respond(ctx, room, who, "422 Refused", `at most ${plural(MAX_SEATS, "seat")}`, "fail");
    return null;
  }
  work.check("buy", "six", "pass", `${ids.length} of ${MAX_SEATS}`);
  await ctx.hop("c-buy-db", `lock and read ${list(wanted)}`, { ms: DB, carry: work.say(`lock ${list(wanted)}`) });
  const waited = await lockRows(work, id, ids);
  work.title = title;
  readRows(work, ids, waited ? "waited" : "held");
  const taken = ids.find((s) => seats.get(s) !== null);
  if (taken) {
    await ctx.hop("c-buy-db", `${taken} held by ${seats.get(taken)}`, { back: true, ms: DB, tone: "read", carry: work.say(status(taken)) });
    work.mark([taken], "x");
    work.check("buy", "once", "fail", status(taken));
    await ctx.wait(THINK / 2);
    await ctx.hop("c-buy-db", "roll back", { ms: DB, tone: "fail", carry: work.say("roll back") });
    locks.releaseAll(id);
    work.end("rolled back", "fail");
    ctx.mark("db", `${work.tag} rolled back`, "fail");
    await ctx.hop("c-api-buy", `${taken} taken`, { back: true, ms: CALL, tone: "fail", carry: work.say(`${taken} is taken`) });
    await respond(ctx, room, who, "409 Conflict", `${taken} is taken`, "fail");
    return null;
  }
  await ctx.hop("c-buy-db", `${list(wanted)} free`, { back: true, ms: DB, tone: "read", carry: work.say(ids.length === 1 ? "is free" : "all free") });
  work.check("buy", "once", "pass", ids.length === 1 ? "is free" : "all free");
  work.mark(ids, "+");
  await ctx.wait(THINK);
  await ctx.hop("c-buy-db", `insert order ${id}, update ${ids.length === 1 ? ids[0] : plural(ids.length, "seat")}, commit`, { ms: DB, carry: work.say(`${plural(ids.length + 1, "row")}, commit`) });
  orders.set(id, { seats: ids, placedAt: room.minute, status: "unpaid" });
  for (const s of ids) seats.set(s, id);
  locks.releaseAll(id);
  work.end("committed", "write");
  ctx.mark("db", marks().db!);
  await ctx.hop("c-buy-db", "committed", { back: true, ms: DB, carry: work.say("committed") });
  await ctx.hop("c-api-buy", `order ${id}, ${PRICE.times(ids.length)}`, { back: true, ms: CALL, carry: work.say(`order ${id}`) });
  await respond(ctx, room, who, "201 Created", `order ${id}`, "ok");
  return id;
}

async function addSeat(ctx: RunContext, who: Buyer, order: number, seat: SeatId): Promise<boolean> {
  const s = String(seat);
  const work = room.begin(letter(who), `${letter(who)} adds ${s}`, [s]);
  await request(ctx, room, who, `POST /orders/${order}/seats  ${s}`, [s]);
  await ctx.hop("c-api-add", `add ${s} to ${order}`, { ms: CALL, carry: `add ${s}` });
  await ctx.hop("c-add-db", `count seats of ${order}`, { ms: DB, tone: "read", carry: `count seats of ${order}` });
  const mine = [...seats].filter(([, o]) => o === order).map(([id]) => id);
  await ctx.hop("c-add-db", plural(mine.length, "seat"), { back: true, ms: DB, tone: "read", carry: plural(mine.length, "seat") });
  readRows(work, mine, "none");
  if (mine.length + 1 > MAX_SEATS) {
    work.mark([s], "x");
    work.check("add", "six", "fail", `${mine.length + 1} of ${MAX_SEATS}`);
    await ctx.hop("c-add-db", "roll back", { ms: DB, tone: "fail", carry: "roll back" });
    work.end("rolled back", "fail");
    ctx.mark("add", `${s} not added`, "fail");
    await ctx.hop("c-api-add", `${mine.length + 1} seats, limit ${MAX_SEATS}`, { back: true, ms: CALL, tone: "fail", carry: "over the limit" });
    await respond(ctx, room, who, "422 Refused", `at most ${plural(MAX_SEATS, "seat")}`, "fail");
    return false;
  }
  work.check("add", "six", "pass", `${mine.length + 1} of ${MAX_SEATS}`);
  await ctx.hop("c-add-db", `lock and read ${s}`, { ms: DB, carry: `lock ${s}` });
  await lockRows(work, order, [s]);
  if (seats.get(s) !== null && seats.get(s) !== order) {
    work.check("add", "once", "fail", status(s));
    await ctx.hop("c-add-db", `${s} ${status(s)}, roll back`, { back: true, ms: DB, tone: "fail" });
    locks.releaseAll(order);
    await respond(ctx, room, who, "409 Conflict", `${s} is taken`, "fail");
    return false;
  }
  work.check("add", "once", "pass", "is free");
  seats.set(s, order);
  orders.get(order)?.seats.push(s);
  locks.releaseAll(order);
  work.end("committed", "write");
  ctx.mark("db", marks().db!);
  await ctx.hop("c-add-db", `update ${s}, commit`, { back: true, ms: DB });
  await respond(ctx, room, who, "200 OK", `${s} added`, "ok");
  return true;
}

async function expire(ctx: RunContext): Promise<void> {
  const cutoff = room.minute - HOLD_MINUTES;
  const work = room.begin("Job", "Expiry job", []);
  await ctx.hop("c-job-db", `free seats unpaid since ${clock(cutoff)}`, { ms: DB, carry: `unpaid since ${clock(cutoff)}` });
  const released: string[] = [];
  for (const [id, o] of orders) {
    if (o.status !== "unpaid" || o.placedAt > cutoff) continue;
    o.status = "expired";
    for (const s of o.seats) {
      if (seats.get(s) !== id) continue;
      seats.set(s, null);
      released.push(s);
    }
  }
  readRows(work, released, "in SQL");
  work.mark(released, "o");
  work.check("job", "pay", "pass", "released");
  work.end("committed", "write");
  ctx.mark("db", marks().db!);
  await ctx.hop("c-job-db", `${plural(released.length, "seat")} released`, { back: true, ms: DB, tone: "ok", carry: `${plural(released.length, "seat")} released` });
}

export const script: Flow = {
  lag: 800,
  reset,
  room: () => room,
  advance: (m) => void (room.minute += m),
  buy,
  addSeat,
  expire,
  marks,
  stored: () => ({
    hall: plan((s) => {
      const o = seats.get(s) ?? null;
      return o === null ? "." : o >= FIRST_ORDER ? "+" : "#";
    }),
    bound: "none",
    touched: grouped(room.touched, (s) => seats.get(s) ?? null),
    orders: [...orders].slice(-3).map(([id, o]) => ({ id, seats: o.seats, status: o.status })),
  }),
};
