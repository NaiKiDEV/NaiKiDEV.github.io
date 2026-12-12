import type { RunContext } from "../kit/types";
import { PERFORMANCE, PRICE, Performance, type Money, SeatTaken, TooManySeats, VersionConflict, clock, list, seatIds, type PerformanceData, type SeatId } from "./domain";
import { DB, FAST, request, respond, type Buyer, type Flow } from "./common";
import { VersionedTable } from "./store";

const KEY = String(PERFORMANCE);
const ATTEMPTS = 3;
let table = new VersionedTable<PerformanceData>();
let minute = 2;
let nextOrder = 1041;

function reset(): void {
  table = new VersionedTable<PerformanceData>();
  table.save(KEY, { id: PERFORMANCE, seats: seatIds().map((id) => ({ id, price: PRICE.cents, order: null })), placed: [] }, 0);
  minute = 2;
  nextOrder = 1041;
}
reset();

type Via = "c-api-prepo" | "c-job-prepo";

function stateMark(): string {
  const row = table.load(KEY)!;
  return `version ${row.version}, ${Performance.fromData(row.data).held()} held`;
}

async function load(ctx: RunContext, via: Via): Promise<{ perf: Performance; version: number }> {
  await ctx.hop(via, `load performance ${PERFORMANCE}`, { ms: FAST, tone: "read" });
  await ctx.hop("c-prepo-db", `read performance ${PERFORMANCE} and its seats`, { ms: DB, tone: "read" });
  const row = table.load(KEY)!;
  await ctx.hop("c-prepo-db", `version ${row.version}, ${row.data.seats.length} seat rows`, { back: true, ms: DB, tone: "read" });
  await ctx.hop(via, `performance, version ${row.version}`, { back: true, ms: FAST, tone: "read" });
  return { perf: Performance.fromData(row.data), version: row.version };
}

async function save(ctx: RunContext, via: Via, perf: Performance, version: number): Promise<number | null> {
  await ctx.hop(via, `save, expects version ${version}`, { ms: FAST });
  await ctx.hop("c-prepo-db", `update if still version ${version}`, { ms: DB });
  try {
    const next = table.save(KEY, perf.toData(), version);
    ctx.mark("performance", `version ${next}, ${perf.held()} held`);
    await ctx.hop("c-prepo-db", "1 row updated", { back: true, ms: DB });
    await ctx.hop(via, `version ${next}`, { back: true, ms: FAST });
    return next;
  } catch (err) {
    if (!(err instanceof VersionConflict)) throw err;
    await ctx.hop("c-prepo-db", `0 rows, now version ${err.actual}`, { back: true, ms: DB, tone: "fail" });
    await ctx.hop(via, "version conflict", { back: true, ms: FAST, tone: "fail" });
    return null;
  }
}

async function change(ctx: RunContext, who: Buyer, order: number, seats: readonly SeatId[], call: string): Promise<boolean> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const { perf, version } = await load(ctx, "c-api-prepo");
    await ctx.hop("c-api-perf", call, { ms: FAST });
    let total: Money;
    try {
      total = perf.hold(order, seats, minute);
    } catch (err) {
      if (err instanceof SeatTaken) {
        await ctx.hop("c-api-perf", `${err.seat} held by ${err.by}`, { back: true, ms: FAST, tone: "fail" });
        await respond(ctx, who, "409 Conflict", `409, ${err.seat} taken`, "fail");
        return false;
      }
      if (err instanceof TooManySeats) {
        await ctx.hop("c-api-perf", `${err.count} seats, limit 6`, { back: true, ms: FAST, tone: "fail" });
        await respond(ctx, who, "422 Unprocessable", "422, limit 6", "fail");
        return false;
      }
      throw err;
    }
    await ctx.hop("c-api-perf", `ok, total ${total}`, { back: true, ms: FAST });
    if ((await save(ctx, "c-api-prepo", perf, version)) !== null) return true;
    if (attempt < ATTEMPTS) ctx.note(`${order} reloads and tries again`, "read");
  }
  await respond(ctx, who, "503 Retry later", "503, busy", "fail");
  return false;
}

async function buy(ctx: RunContext, who: Buyer, seats: readonly SeatId[]): Promise<number | null> {
  const id = nextOrder++;
  await request(ctx, who, `POST /orders  ${list(seats)}`);
  if (!(await change(ctx, who, id, seats, `hold ${list(seats)} for ${id}`))) return null;
  await respond(ctx, who, "201 Created", `201, order ${id}`, "ok");
  return id;
}

async function addSeat(ctx: RunContext, who: Buyer, order: number, seat: SeatId): Promise<boolean> {
  await request(ctx, who, `POST /orders/${order}/seats  ${seat}`);
  if (!(await change(ctx, who, order, [seat], `hold ${seat} for ${order}`))) return false;
  await respond(ctx, who, "200 OK", `200, ${seat} added`, "ok");
  return true;
}

async function expire(ctx: RunContext): Promise<void> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const { perf, version } = await load(ctx, "c-job-prepo");
    await ctx.hop("c-job-perf", `release unpaid seats, ${clock(minute)}`, { ms: FAST });
    const released = perf.releaseExpired(minute);
    await ctx.hop("c-job-perf", released.length ? `released ${list(released)}` : "nothing due", { back: true, ms: FAST, tone: "read" });
    if (released.length === 0) return;
    if ((await save(ctx, "c-job-prepo", perf, version)) !== null) return;
  }
}

export const big: Flow = {
  reset,
  now: () => minute,
  advance: (m) => void (minute += m),
  buy,
  addSeat,
  expire,
  marks: () => ({ performance: stateMark() }),
};
