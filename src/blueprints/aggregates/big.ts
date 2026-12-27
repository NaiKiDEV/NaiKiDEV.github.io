import type { RunContext } from "../kit/types";
import { FIRST_ORDER, HOLD_MINUTES, MAX_SEATS, PERFORMANCE, PRICE, Performance, SeatTaken, TooManySeats, VersionConflict, clock, list, plural, type PerformanceData, type SeatId } from "./domain";
import { CALL, DB, grouped, letter, loadCarry, request, respond, type Flow } from "./common";
import { Room, plan, type Buyer, type Work } from "./room";
import { EARLIER_ORDERS, SEATS, SOLD } from "./seed";
import { VersionedTable } from "./store";

const KEY = String(PERFORMANCE);
const ATTEMPTS = 3;

let table = new VersionedTable<PerformanceData>();
let room = new Room();

function reset(): void {
  room = new Room();
  table = new VersionedTable<PerformanceData>();
  table.seed(
    KEY,
    {
      id: PERFORMANCE,
      seats: SEATS.map((id) => ({ id, price: PRICE.cents, order: SOLD.get(id) ?? null })),
      placed: EARLIER_ORDERS.map((o) => ({ order: o.id, at: o.placedAt, paid: true })),
    },
    EARLIER_ORDERS.length + 1,
  );
}
reset();

const stored = (): { version: number; data: PerformanceData } => table.peek(KEY)!;
const takenCount = (): number => stored().data.seats.filter((s) => s.order !== null).length;

function marks(): Record<string, string> {
  return { performance: `version ${stored().version}`, db: `${takenCount()} of ${SEATS.length} taken` };
}

async function load(ctx: RunContext, work: Work): Promise<{ perf: Performance; version: number }> {
  await ctx.hop("c-api-prepo", `load performance ${PERFORMANCE}`, { ms: CALL, tone: "read", carry: work.say("load") });
  await ctx.hop("c-prepo-db", `read performance ${PERFORMANCE} and its seats`, { ms: DB, tone: "read", carry: work.say("read all seats") });
  const row = table.load(KEY)!;
  await ctx.hop("c-prepo-db", `version ${row.version}, ${row.data.seats.length} seat rows`, { back: true, ms: DB, tone: "read", carry: loadCarry(work, row.data.seats.length, row.version) });
  const perf = Performance.fromData(row.data);
  work.load(
    plan((s) => (perf.holder(s) === null ? "." : "#")),
    "hall",
    String(row.version),
  );
  await ctx.hop("c-api-prepo", `performance, version ${row.version}`, { back: true, ms: CALL, tone: "read", carry: work.say(`version ${row.version}`) });
  return { perf, version: row.version };
}

async function save(ctx: RunContext, work: Work, perf: Performance, version: number): Promise<boolean> {
  await ctx.hop("c-api-prepo", `save, expects version ${version}`, { ms: CALL, carry: work.say("save") });
  await ctx.hop("c-prepo-db", `update if still version ${version}`, { ms: DB, carry: work.say(`save over version ${version}`) });
  try {
    const next = table.save(KEY, perf.toData(), version);
    work.end(String(next), "write");
    ctx.mark("performance", `version ${next}`);
    ctx.mark("db", marks().db!);
    await ctx.hop("c-prepo-db", "1 row updated", { back: true, ms: DB, carry: work.say(`now version ${next}`) });
    await ctx.hop("c-api-prepo", `version ${next}`, { back: true, ms: CALL, carry: work.say("saved") });
    return true;
  } catch (err) {
    if (!(err instanceof VersionConflict)) throw err;
    work.end(`refused, now ${err.actual}`, "fail");
    ctx.mark("db", `${work.say(`expected version ${err.expected}`)}`, "fail");
    await ctx.hop("c-prepo-db", `0 rows, now version ${err.actual}`, { back: true, ms: DB, tone: "fail", carry: work.say(`version is ${err.actual}`) });
    await ctx.hop("c-api-prepo", "version conflict", { back: true, ms: CALL, tone: "fail", carry: work.say("conflict") });
    return false;
  }
}

async function change(ctx: RunContext, who: Buyer, work: Work, order: number, seats: readonly SeatId[]): Promise<boolean> {
  const names = seats.map(String);
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const { perf, version } = await load(ctx, work);
    await ctx.hop("c-api-perf", `hold ${list(seats)} for ${order}`, { ms: CALL, carry: work.say(`hold ${list(seats)}`) });
    try {
      const total = perf.hold(order, seats, room.minute);
      work.mark(names, "+");
      work.check("performance", "once", "pass", names.length === 1 ? "is free" : "all free");
      work.check("performance", "six", "pass", `${perf.heldBy(order)} of ${MAX_SEATS}`);
      work.check("performance", "pay", "open", `due ${clock(room.minute + HOLD_MINUTES)}`);
      await ctx.hop("c-api-perf", `ok, total ${total}`, { back: true, ms: CALL, carry: work.say(`total ${total}`) });
    } catch (err) {
      if (err instanceof SeatTaken) {
        work.mark([String(err.seat)], "x");
        work.check("performance", "once", "fail", `held by ${err.by}`);
        work.end("not saved", "muted");
        await ctx.hop("c-api-perf", `${err.seat} held by ${err.by}`, { back: true, ms: CALL, tone: "fail", carry: work.say(`${err.seat} is taken`) });
        await respond(ctx, room, who, "409 Conflict", `${err.seat} is taken`, "fail");
        return false;
      }
      if (err instanceof TooManySeats) {
        work.mark(names, "x");
        work.check("performance", "once", "pass", "is free");
        work.check("performance", "six", "fail", `${err.count} of ${MAX_SEATS}`);
        work.end("not saved", "muted");
        await ctx.hop("c-api-perf", `${err.count} seats, limit ${MAX_SEATS}`, { back: true, ms: CALL, tone: "fail", carry: work.say("over the limit") });
        await respond(ctx, room, who, "422 Refused", `at most ${plural(MAX_SEATS, "seat")}`, "fail");
        return false;
      }
      throw err;
    }
    if (await save(ctx, work, perf, version)) return true;
  }
  await respond(ctx, room, who, "503 Retry", "busy, try again", "fail");
  return false;
}

async function buy(ctx: RunContext, who: Buyer, seats: readonly SeatId[]): Promise<number | null> {
  const id = room.newOrder();
  const names = seats.map(String);
  const work = room.begin(letter(who), `${letter(who)}, order ${id}`, names);
  await request(ctx, room, who, `POST /orders  ${list(seats)}`, names);
  if (!(await change(ctx, who, work, id, seats))) return null;
  await respond(ctx, room, who, "201 Created", `order ${id}`, "ok");
  return id;
}

async function addSeat(ctx: RunContext, who: Buyer, order: number, seat: SeatId): Promise<boolean> {
  const work = room.begin(letter(who), `${letter(who)} adds ${seat}`, [String(seat)]);
  await request(ctx, room, who, `POST /orders/${order}/seats  ${seat}`, [String(seat)]);
  if (!(await change(ctx, who, work, order, [seat]))) return false;
  await respond(ctx, room, who, "200 OK", `${seat} added`, "ok");
  return true;
}

async function expire(ctx: RunContext): Promise<void> {
  const work = room.begin("Job", "Expiry job", []);
  await ctx.hop("c-job-api", `release unpaid seats, ${clock(room.minute)}`, { ms: CALL, carry: "release unpaid" });
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const { perf, version } = await load(ctx, work);
    await ctx.hop("c-api-perf", `release unpaid seats, ${clock(room.minute)}`, { ms: CALL, carry: `unpaid at ${clock(room.minute)}` });
    const released = perf.releaseExpired(room.minute);
    work.mark(released.map(String), "o");
    work.check("performance", "pay", released.length ? "pass" : "open", released.length ? "released" : "none due");
    await ctx.hop("c-api-perf", released.length ? `released ${list(released)}` : "nothing due", { back: true, ms: CALL, tone: "event", carry: `${plural(released.length, "seat")} released` });
    if (released.length === 0 || (await save(ctx, work, perf, version))) break;
  }
  await ctx.hop("c-job-api", "done", { back: true, ms: CALL, tone: "ok" });
}

export const big: Flow = {
  lag: 800,
  reset,
  room: () => room,
  advance: (m) => void (room.minute += m),
  buy,
  addSeat,
  expire,
  marks,
  stored: () => {
    const { data } = stored();
    const holder = new Map(data.seats.map((s) => [s.id, s.order]));
    const placed = data.placed.slice(-3).map((p) => ({ id: p.order, seats: data.seats.filter((s) => s.order === p.order).map((s) => s.id), status: p.paid ? "paid" : "unpaid" }));
    return {
      hall: plan((s) => (holder.get(s) === null ? "." : holder.get(s)! >= FIRST_ORDER ? "+" : "#")),
      bound: "hall",
      touched: grouped(room.touched, (s) => holder.get(s) ?? null),
      orders: placed,
      placed: data.placed.length,
    };
  },
};
