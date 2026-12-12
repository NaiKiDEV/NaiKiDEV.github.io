import type { RunContext } from "../kit/types";
import { HOLD_MINUTES, Order, PERFORMANCE, PRICE, SeatHold, SeatTaken, TooManySeats, VersionConflict, clock, list, plural, seatIds, type HoldData, type OrderData, type OrderEvent, type SeatId } from "./domain";
import { DB, FAST, request, respond, type Buyer, type Flow } from "./common";
import { VersionedTable } from "./store";



let orders = new VersionedTable<OrderData>();
let holds = new VersionedTable<HoldData>();

const deadlines = new Map<number, number>();
let minute = 2;
let nextOrder = 1041;
let lastHold = "";

function reset(): void {
  orders = new VersionedTable<OrderData>();
  holds = new VersionedTable<HoldData>();
  for (const seat of seatIds()) holds.save(seat, { seat, order: null }, 0);
  deadlines.clear();
  minute = 2;
  nextOrder = 1041;
  lastHold = "B7";
}
reset();

function holdMark(seat: string): string {
  const row = holds.load(seat)!;
  return `${seat}: ${row.data.order ?? "free"}, version ${row.version}`;
}

interface HoldResult {
  saved: SeatId[];
  conflicted: SeatId[];
  taken?: SeatTaken;
}


async function holdSeats(ctx: RunContext, order: number, seats: readonly SeatId[]): Promise<HoldResult> {
  const one = seats.length === 1;
  const first = String(seats[0]);
  await ctx.hop("c-api-hrepo", one ? `load hold ${first}` : `load holds ${list(seats)}`, { ms: FAST, tone: "read" });
  await ctx.hop("c-hrepo-db", one ? `read hold ${first}` : `read ${seats.length} holds`, { ms: DB, tone: "read" });
  const loaded = seats.map((s) => {
    const row = holds.load(String(s))!;
    return { seat: s, version: row.version, hold: SeatHold.fromData(row.data) };
  });
  const state = (h: SeatHold): string => (h.order === null ? "free" : `held by ${h.order}`);
  await ctx.hop("c-hrepo-db", one ? `version ${loaded[0]!.version}, ${state(loaded[0]!.hold)}` : `${seats.length} rows`, { back: true, ms: DB, tone: "read" });
  await ctx.hop("c-api-hrepo", one ? `hold ${first}, version ${loaded[0]!.version}` : `${seats.length} holds`, { back: true, ms: FAST, tone: "read" });

  await ctx.hop("c-api-hold", one ? `hold for ${order}` : `hold each for ${order}`, { ms: FAST });
  for (const l of loaded) {
    try {
      l.hold.hold(order);
    } catch (err) {
      if (!(err instanceof SeatTaken)) throw err;
      await ctx.hop("c-api-hold", `${err.seat} held by ${err.by}`, { back: true, ms: FAST, tone: "fail" });
      return { saved: [], conflicted: [], taken: err };
    }
  }
  await ctx.hop("c-api-hold", "ok", { back: true, ms: FAST });

  await ctx.hop("c-api-hrepo", one ? `save, expects version ${loaded[0]!.version}` : `save ${seats.length} holds`, { ms: FAST });
  await ctx.hop("c-hrepo-db", one ? `update if still version ${loaded[0]!.version}` : `${seats.length} updates, a transaction each`, { ms: DB });
  const saved: SeatId[] = [];
  const conflicted: { seat: SeatId; actual: number }[] = [];
  for (const l of loaded) {
    try {
      holds.save(String(l.seat), l.hold.toData(), l.version);
      saved.push(l.seat);
    } catch (err) {
      if (!(err instanceof VersionConflict)) throw err;
      conflicted.push({ seat: l.seat, actual: err.actual });
    }
  }
  if (saved.length) {
    lastHold = String(saved[0]);
    ctx.mark("hold", holdMark(lastHold));
  }
  if (conflicted.length) {
    const c = conflicted[0]!;
    await ctx.hop("c-hrepo-db", one ? `0 rows, now version ${c.actual}` : `${conflicted.length} of ${seats.length} conflicted`, { back: true, ms: DB, tone: "fail" });
    await ctx.hop("c-api-hrepo", "version conflict", { back: true, ms: FAST, tone: "fail" });
    return { saved, conflicted: conflicted.map((x) => x.seat) };
  }
  await ctx.hop("c-hrepo-db", one ? "1 row updated" : `${saved.length} rows updated`, { back: true, ms: DB });
  await ctx.hop("c-api-hrepo", "saved", { back: true, ms: FAST });
  return { saved, conflicted: [] };
}


async function releaseHolds(ctx: RunContext, order: number, seats: readonly SeatId[]): Promise<void> {
  if (seats.length === 0) return;
  await ctx.hop("c-hrepo-db", `release ${list(seats)}, a transaction each`, { ms: DB });
  for (const s of seats) {
    for (;;) {
      const row = holds.load(String(s))!;
      const hold = SeatHold.fromData(row.data);
      if (!hold.release(order)) break;
      try {
        holds.save(String(s), hold.toData(), row.version);
        break;
      } catch (err) {
        if (!(err instanceof VersionConflict)) throw err;
      }
    }
  }
  lastHold = String(seats[0]);
  ctx.mark("hold", holdMark(lastHold));
  await ctx.hop("c-hrepo-db", `${seats.length} released`, { back: true, ms: DB });
}

async function publish(ctx: RunContext, events: readonly OrderEvent[]): Promise<void> {
  for (const e of events) {
    if (e.type === "OrderPlaced") {
      await ctx.hop("e-order-job", `order ${e.order} placed`, { ms: 300, tone: "event" });
      deadlines.set(e.order, e.at + HOLD_MINUTES);
      ctx.note(`payment for ${e.order} due ${clock(e.at + HOLD_MINUTES)}`, "event");
    } else {
      await ctx.hop("e-order-hold", `order ${e.order} expired`, { ms: 300, tone: "event" });
      await releaseHolds(ctx, e.order, e.seats);
    }
  }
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
  await ctx.hop("c-api-order", `ok, total ${order.total}`, { back: true, ms: FAST });

  const held: SeatId[] = [];
  let pending: readonly SeatId[] = wanted;
  for (let attempt = 1; pending.length > 0; attempt++) {
    const r = await holdSeats(ctx, id, pending);
    held.push(...r.saved);
    if (r.taken) {
      await releaseHolds(ctx, id, held);
      await respond(ctx, who, "409 Conflict", `409, ${r.taken.seat} taken`, "fail");
      return null;
    }
    pending = r.conflicted;
    if (pending.length && attempt === 3) {
      await releaseHolds(ctx, id, held);
      await respond(ctx, who, "503 Retry later", "503, busy", "fail");
      return null;
    }
    if (pending.length) ctx.note(`${id} reloads ${list(pending)}`, "read");
  }

  await ctx.hop("c-api-orepo", `add order ${id}`, { ms: FAST });
  await ctx.hop("c-orepo-db", `insert order ${id}`, { ms: DB });
  const v = orders.save(String(id), order.toData(), 0);
  await ctx.hop("c-orepo-db", "1 row", { back: true, ms: DB });
  await ctx.hop("c-api-orepo", `order ${id}, version ${v}`, { back: true, ms: FAST });
  await publish(ctx, order.pullEvents());
  await respond(ctx, who, "201 Created", `201, order ${id}`, "ok");
  return id;
}

async function loadOrder(ctx: RunContext, via: "c-api-orepo" | "c-job-orepo", id: number): Promise<{ order: Order; version: number }> {
  await ctx.hop(via, `load order ${id}`, { ms: FAST, tone: "read" });
  await ctx.hop("c-orepo-db", `read order ${id}`, { ms: DB, tone: "read" });
  const row = orders.load(String(id))!;
  await ctx.hop("c-orepo-db", `version ${row.version}, ${plural(row.data.seats.length, "seat")}`, { back: true, ms: DB, tone: "read" });
  await ctx.hop(via, `order ${id}, version ${row.version}`, { back: true, ms: FAST, tone: "read" });
  return { order: Order.fromData(row.data), version: row.version };
}

async function saveOrder(ctx: RunContext, via: "c-api-orepo" | "c-job-orepo", order: Order, version: number): Promise<number> {
  await ctx.hop(via, `save, expects version ${version}`, { ms: FAST });
  await ctx.hop("c-orepo-db", `update if still version ${version}`, { ms: DB });
  const next = orders.save(String(order.id), order.toData(), version);
  await ctx.hop("c-orepo-db", "1 row updated", { back: true, ms: DB });
  await ctx.hop(via, `version ${next}`, { back: true, ms: FAST });
  return next;
}

async function addSeat(ctx: RunContext, who: Buyer, id: number, seat: SeatId): Promise<boolean> {
  await request(ctx, who, `POST /orders/${id}/seats  ${seat}`);
  const { order, version } = await loadOrder(ctx, "c-api-orepo", id);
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
  const r = await holdSeats(ctx, id, [seat]);
  if (r.taken || r.conflicted.length) {
    await respond(ctx, who, "409 Conflict", `409, ${seat} taken`, "fail");
    return false;
  }
  await saveOrder(ctx, "c-api-orepo", order, version);
  await respond(ctx, who, "200 OK", `200, ${seat} added`, "ok");
  return true;
}

async function expire(ctx: RunContext): Promise<void> {
  const due = [...deadlines].filter(([, at]) => at <= minute).map(([id]) => id);
  if (due.length === 0) {
    ctx.note(`${clock(minute)}, no payment due`, "read");
    return;
  }
  for (const id of due) {
    const { order, version } = await loadOrder(ctx, "c-job-orepo", id);
    await ctx.hop("c-job-order", `expire at ${clock(minute)}`, { ms: FAST });
    const expired = order.expire(minute);
    await ctx.hop("c-job-order", expired ? "expired" : `already ${order.status}`, { back: true, ms: FAST, tone: expired ? "event" : "read" });
    deadlines.delete(id);
    if (!expired) continue;
    await saveOrder(ctx, "c-job-orepo", order, version);
    const still = order.seats.filter((s) => holds.load(String(s))!.data.order === id);
    ctx.note(`${id} expired, still holding ${list(still)}`, "event");
    await publish(ctx, order.pullEvents());
  }
}

export const small: Flow = {
  reset,
  now: () => minute,
  advance: (m) => void (minute += m),
  buy,
  addSeat,
  expire,
  marks: () => ({ hold: holdMark(lastHold) }),
};
