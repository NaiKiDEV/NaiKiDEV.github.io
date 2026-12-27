import type { RunContext } from "../kit/types";
import { FIRST_ORDER, HOLD_MINUTES, MAX_SEATS, Order, PERFORMANCE, PRICE, SeatHold, SeatTaken, TooManySeats, VersionConflict, clock, list, plural, type HoldData, type OrderData, type OrderEvent, type SeatId } from "./domain";
import { CALL, DB, grouped, letter, loadCarry, request, respond, type Flow } from "./common";
import { Room, plan, type Buyer, type Work } from "./room";
import { EARLIER_ORDERS, SEATS, SOLD } from "./seed";
import { VersionedTable } from "./store";

const HANDLER_LAG = 900;

let orders = new VersionedTable<OrderData>();
let holds = new VersionedTable<HoldData>();
let room = new Room();
const deadlines = new Map<number, number>();

function reset(): void {
  room = new Room();
  deadlines.clear();
  orders = new VersionedTable<OrderData>();
  holds = new VersionedTable<HoldData>();
  for (const seat of SEATS) holds.seed(seat, { seat, order: SOLD.get(seat) ?? null }, SOLD.has(seat) ? 2 : 1);
  for (const o of EARLIER_ORDERS) {
    orders.seed(String(o.id), { id: o.id, performance: PERFORMANCE, seats: [...o.seats], total: PRICE.cents * o.seats.length, status: "paid", placedAt: o.placedAt }, 2);
  }
}
reset();

const holderOf = (seat: string): number | null => holds.peek(seat)?.data.order ?? null;
const takenCount = (): number => holds.values().filter((h) => h.order !== null).length;
const marks = (): Record<string, string> => ({ db: `${takenCount()} of ${SEATS.length} taken` });

export function describe(order: Order): { id: number; seats: string[]; total: string; status: string } {
  return { id: order.id, seats: order.seats.map(String), total: String(order.total), status: order.status === "awaiting payment" ? "unpaid" : order.status };
}

interface HoldResult {
  saved: SeatId[];
  conflicted: SeatId[];
  taken?: SeatTaken;
}

async function holdSeats(ctx: RunContext, work: Work, order: number, seats: readonly SeatId[]): Promise<HoldResult> {
  const names = seats.map(String);
  const what = seats.length === 1 ? `hold ${names[0]}` : `${seats.length} holds`;
  await ctx.hop("c-api-hrepo", `load ${what}`, { ms: CALL, tone: "read", carry: work.say(`load ${what}`) });
  await ctx.hop("c-hrepo-db", `read ${what}`, { ms: DB, tone: "read", carry: work.say(`read ${what}`) });
  const loaded = seats.map((s) => {
    const row = holds.load(String(s))!;
    return { seat: s, version: row.version, hold: SeatHold.fromData(row.data) };
  });
  const first = loaded[0]!;
  await ctx.hop("c-hrepo-db", `${plural(loaded.length, "row")}, version ${first.version}`, { back: true, ms: DB, tone: "read", carry: loadCarry(work, loaded.length, first.version) });
  const before = new Map(loaded.map((l) => [String(l.seat), l.hold.order]));
  work.load(
    plan((s) => (!before.has(s) ? "-" : before.get(s) === null ? "." : "#")),
    "seats",
    String(first.version),
  );
  await ctx.hop("c-api-hrepo", what, { back: true, ms: CALL, tone: "read", carry: work.say(`version ${first.version}`) });

  await ctx.hop("c-api-hold", `hold for ${order}`, { ms: CALL, carry: work.say(`hold ${list(seats)}`) });
  for (const l of loaded) {
    try {
      l.hold.hold(order);
    } catch (err) {
      if (!(err instanceof SeatTaken)) throw err;
      work.mark([String(err.seat)], "x");
      work.check("hold", "once", "fail", `held by ${err.by}`);
      work.end("not saved", "muted");
      await ctx.hop("c-api-hold", `${err.seat} held by ${err.by}`, { back: true, ms: CALL, tone: "fail", carry: work.say(`${err.seat} is taken`) });
      return { saved: [], conflicted: [], taken: err };
    }
  }
  work.mark(names, "+");
  work.check("hold", "once", "pass", names.length === 1 ? "is free" : "all free");
  await ctx.hop("c-api-hold", "held", { back: true, ms: CALL, carry: work.say("held") });

  await ctx.hop("c-api-hrepo", `save ${what}`, { ms: CALL, carry: work.say(`save ${what}`) });
  await ctx.hop("c-hrepo-db", seats.length === 1 ? `update if still version ${first.version}` : `${seats.length} updates, a transaction each`, { ms: DB, carry: work.say(`save over version ${first.version}`) });
  const saved: SeatId[] = [];
  const conflicted: { seat: SeatId; actual: number }[] = [];
  let version = first.version;
  for (const l of loaded) {
    try {
      version = holds.save(String(l.seat), l.hold.toData(), l.version);
      saved.push(l.seat);
    } catch (err) {
      if (!(err instanceof VersionConflict)) throw err;
      conflicted.push({ seat: l.seat, actual: err.actual });
    }
  }
  const lost = conflicted[0];
  if (lost) {
    work.end(`refused, now ${lost.actual}`, "fail");
    ctx.mark("db", work.say(`expected version ${first.version}`), "fail");
    await ctx.hop("c-hrepo-db", `${conflicted.length} of ${seats.length} refused, now version ${lost.actual}`, { back: true, ms: DB, tone: "fail", carry: work.say(`version is ${lost.actual}`) });
    await ctx.hop("c-api-hrepo", "version conflict", { back: true, ms: CALL, tone: "fail", carry: work.say("conflict") });
    return { saved, conflicted: conflicted.map((x) => x.seat) };
  }
  work.end(seats.length === 1 ? String(version) : `${version} on each`, "write");
  ctx.mark("db", marks().db!);
  await ctx.hop("c-hrepo-db", `${plural(saved.length, "row")} updated`, { back: true, ms: DB, carry: work.say(`now version ${version}`) });
  await ctx.hop("c-api-hrepo", "saved", { back: true, ms: CALL, carry: work.say("saved") });
  return { saved, conflicted: [] };
}

async function releaseHolds(ctx: RunContext, work: Work, order: number, seats: readonly SeatId[]): Promise<void> {
  if (seats.length === 0) return;
  await ctx.hop("c-hrepo-db", `release ${list(seats)}, a transaction each`, { ms: DB, tone: "event", carry: `release ${list(seats)}` });
  const names = new Set(seats.map(String));
  work.load(
    plan((s) => (names.has(s) ? "#" : "-")),
    "seats",
    String(holds.version(String(seats[0]))),
  );
  let version = 0;
  for (const s of seats) {
    const row = holds.load(String(s))!;
    const hold = SeatHold.fromData(row.data);
    if (hold.release(order)) version = holds.save(String(s), hold.toData(), row.version);
  }
  work.mark([...names], "o");
  work.end(seats.length === 1 ? String(version) : `${version} on each`, "write");
  ctx.mark("db", marks().db!);
  await ctx.hop("c-hrepo-db", `${seats.length} released`, { back: true, ms: DB, tone: "event", carry: "released" });
}

async function publish(ctx: RunContext, work: Work, events: readonly OrderEvent[]): Promise<void> {
  for (const e of events) {
    if (e.type === "OrderPlaced") {
      await ctx.hop("e-order-job", `order ${e.order} placed`, { ms: DB, tone: "event", carry: `order ${e.order} placed` });
      deadlines.set(e.order, e.at + HOLD_MINUTES);
      work.check("job", "pay", "open", `due ${clock(e.at + HOLD_MINUTES)}`);
    } else {
      await ctx.hop("e-order-hold", `order ${e.order} expired`, { ms: HANDLER_LAG, tone: "event", carry: `order ${e.order} expired` });
      await ctx.hop("c-api-hrepo", `release holds of ${e.order}`, { ms: CALL, tone: "event", carry: `release ${list(e.seats)}` });
      await releaseHolds(ctx, work, e.order, e.seats);
    }
  }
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
  work.order = describe(order);
  work.check("order", "six", "pass", `${order.seats.length} of ${MAX_SEATS}`);
  await ctx.hop("c-api-order", `ok, total ${order.total}`, { back: true, ms: CALL, carry: work.say(`total ${order.total}`) });

  const held: SeatId[] = [];
  let pending: readonly SeatId[] = wanted;
  for (let attempt = 1; pending.length > 0; attempt++) {
    const r = await holdSeats(ctx, work, id, pending);
    held.push(...r.saved);
    if (r.taken || (r.conflicted.length && attempt === 3)) {
      await releaseHolds(ctx, work, id, held);
      work.dropped = true;
      if (r.taken) await respond(ctx, room, who, "409 Conflict", `${r.taken.seat} is taken`, "fail");
      else await respond(ctx, room, who, "503 Retry", "busy, try again", "fail");
      return null;
    }
    pending = r.conflicted;
  }

  await ctx.hop("c-api-orepo", `add order ${id}`, { ms: CALL, carry: work.say("save order") });
  await ctx.hop("c-orepo-db", `insert order ${id}`, { ms: DB, carry: work.say(`insert order ${id}`) });
  const v = orders.save(String(id), order.toData(), 0);
  await ctx.hop("c-orepo-db", "1 row", { back: true, ms: DB, carry: work.say(`now version ${v}`) });
  await ctx.hop("c-api-orepo", `order ${id}, version ${v}`, { back: true, ms: CALL, carry: work.say("saved") });
  await publish(ctx, work, order.pullEvents());
  await respond(ctx, room, who, "201 Created", `order ${id}`, "ok");
  return id;
}

type Via = "c-api-orepo" | "c-job-orepo";

async function loadOrder(ctx: RunContext, via: Via, id: number): Promise<{ order: Order; version: number }> {
  await ctx.hop(via, `load order ${id}`, { ms: CALL, tone: "read", carry: `load order ${id}` });
  await ctx.hop("c-orepo-db", `read order ${id}`, { ms: DB, tone: "read", carry: `read order ${id}` });
  const row = orders.load(String(id))!;
  await ctx.hop("c-orepo-db", `version ${row.version}, ${plural(row.data.seats.length, "seat")}`, { back: true, ms: DB, tone: "read", carry: `1 row, version ${row.version}` });
  await ctx.hop(via, `order ${id}, version ${row.version}`, { back: true, ms: CALL, tone: "read", carry: `version ${row.version}` });
  return { order: Order.fromData(row.data), version: row.version };
}

async function saveOrder(ctx: RunContext, via: Via, order: Order, version: number): Promise<void> {
  await ctx.hop(via, `save, expects version ${version}`, { ms: CALL, carry: "save order" });
  await ctx.hop("c-orepo-db", `update if still version ${version}`, { ms: DB, carry: `save over version ${version}` });
  const next = orders.save(String(order.id), order.toData(), version);
  await ctx.hop("c-orepo-db", "1 row updated", { back: true, ms: DB, carry: `now version ${next}` });
  await ctx.hop(via, `version ${next}`, { back: true, ms: CALL, carry: "saved" });
}

async function addSeat(ctx: RunContext, who: Buyer, id: number, seat: SeatId): Promise<boolean> {
  const work = room.begin(letter(who), `${letter(who)} adds ${seat}`, [String(seat)]);
  await request(ctx, room, who, `POST /orders/${id}/seats  ${seat}`, [String(seat)]);
  const { order, version } = await loadOrder(ctx, "c-api-orepo", id);
  work.order = describe(order);
  await ctx.hop("c-api-order", `add ${seat}`, { ms: CALL, carry: `add ${seat}` });
  try {
    order.addSeat(seat, PRICE);
  } catch (err) {
    if (!(err instanceof TooManySeats)) throw err;
    work.check("order", "six", "fail", `${err.count} of ${MAX_SEATS}`);
    ctx.mark("order", `${seat} not added`, "fail");
    await ctx.hop("c-api-order", `${err.count} seats, limit ${MAX_SEATS}`, { back: true, ms: CALL, tone: "fail", carry: "over the limit" });
    await respond(ctx, room, who, "422 Refused", `at most ${plural(MAX_SEATS, "seat")}`, "fail");
    return false;
  }
  work.order = describe(order);
  work.check("order", "six", "pass", `${order.seats.length} of ${MAX_SEATS}`);
  await ctx.hop("c-api-order", `ok, total ${order.total}`, { back: true, ms: CALL, carry: `total ${order.total}` });
  const r = await holdSeats(ctx, work, id, [seat]);
  if (r.taken || r.conflicted.length) {
    await respond(ctx, room, who, "409 Conflict", `${seat} is taken`, "fail");
    return false;
  }
  await saveOrder(ctx, "c-api-orepo", order, version);
  await respond(ctx, room, who, "200 OK", `${seat} added`, "ok");
  return true;
}

async function expire(ctx: RunContext): Promise<void> {
  const due = [...deadlines].filter(([, at]) => at <= room.minute).map(([id]) => id);
  for (const id of due) {
    const work = room.begin("Expiry", "Expiry process", []);
    const { order, version } = await loadOrder(ctx, "c-job-orepo", id);
    work.order = describe(order);
    await ctx.hop("c-job-order", `expire at ${clock(room.minute)}`, { ms: CALL, tone: "event", carry: `unpaid at ${clock(room.minute)}` });
    const expired = order.expire(room.minute);
    work.order = describe(order);
    await ctx.hop("c-job-order", expired ? "expired" : `already ${order.status}`, { back: true, ms: CALL, tone: "event", carry: order.status });
    deadlines.delete(id);
    if (!expired) continue;
    await saveOrder(ctx, "c-job-orepo", order, version);
    await publish(ctx, work, order.pullEvents());
  }
}

export function lateRelease(): "none" | "seats held" | "released" {
  const expired = orders.values().filter((o) => o.status === "expired");
  if (expired.length === 0) return "none";
  return expired.some((o) => o.seats.some((s) => holderOf(s) === o.id)) ? "seats held" : "released";
}

export const small: Flow = {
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
      const o = holderOf(s);
      return o === null ? "." : o >= FIRST_ORDER ? "+" : "#";
    }),
    bound: "seats",
    touched: grouped(room.touched, holderOf, (s) => `version ${holds.version(s)}`),
    orders: orders.values().slice(-3).map((o) => ({ id: o.id, seats: o.seats, status: o.status === "awaiting payment" ? "unpaid" : o.status, version: orders.version(String(o.id)) })),
  }),
};
