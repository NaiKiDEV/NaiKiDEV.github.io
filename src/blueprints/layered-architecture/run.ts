import type { BlueprintRuntime, RunContext } from "../kit/types";

const PRICE = "45.00";
const ROWS = ["A", "B", "C", "D", "E"];
const PER_ROW = 8;
const TOTAL = ROWS.length * PER_ROW;

class SeatTaken extends Error {}

class Order {
  constructor(
    readonly id: number,
    readonly seat: string,
  ) {}

  static place(id: number, seat: Seat): Order {
    if (seat.sold) throw new SeatTaken(seat.id);
    return new Order(id, seat.id);
  }
}

interface Seat {
  id: string;
  sold: boolean;
}

const seats = new Map<string, Seat>();
let nextOrder = 1041;

function reset(): void {
  seats.clear();
  nextOrder = 1041;
  ROWS.forEach((row, r) => {
    for (let n = 1; n <= PER_ROW; n++) seats.set(`${row}${n}`, { id: `${row}${n}`, sold: (r * PER_ROW + n) % 3 === 0 });
  });
}
reset();

const sold = (): number => [...seats.values()].filter((s) => s.sold).length;
const pick = (): Seat => [...seats.values()].find((s) => !s.sold) ?? seats.get("A1")!;

async function load(ctx: RunContext, id: string): Promise<Seat> {
  const seat = seats.get(id)!;
  const state = seat.sold ? "sold" : "free";
  switch (ctx.variant) {
    case "inverted":
      await ctx.hop("c-booking-oport", `load seat ${id}`, { ms: 160 });
      await ctx.hop("c-oport-orders", `load seat ${id}`, { ms: 140 });
      await ctx.hop("c-orders-db", `SELECT seat ${id}`, { ms: 300 });
      await ctx.hop("c-orders-db", state, { back: true, ms: 300 });
      await ctx.hop("c-oport-orders", `seat ${id}`, { back: true, ms: 140 });
      await ctx.hop("c-booking-oport", `seat ${id}`, { back: true, ms: 160 });
      break;
    case "slices":
      await ctx.hop("c-booking-db", `SELECT seat ${id}`, { ms: 340 });
      await ctx.hop("c-booking-db", state, { back: true, ms: 340 });
      break;
    default:
      await ctx.hop("c-booking-orders", `load seat ${id}`, { ms: 200 });
      await ctx.hop("c-orders-db", `SELECT seat ${id}`, { ms: 300 });
      await ctx.hop("c-orders-db", state, { back: true, ms: 300 });
      await ctx.hop("c-booking-orders", `seat ${id}`, { back: true, ms: 200 });
  }
  return { ...seat };
}

async function charge(ctx: RunContext): Promise<void> {
  if (ctx.variant === "inverted") {
    await ctx.hop("c-booking-pport", `charge ${PRICE}`, { ms: 160 });
    await ctx.hop("c-pport-pay", `charge ${PRICE}`, { ms: 140 });
  } else {
    await ctx.hop("c-booking-pay", `charge ${PRICE}`, { ms: 200 });
  }
  await ctx.hop("c-pay-psp", "POST /charges", { ms: 460 });
  await ctx.hop("c-pay-psp", "approved", { back: true, ms: 460 });
  if (ctx.variant === "inverted") {
    await ctx.hop("c-pport-pay", "approved", { back: true, ms: 140 });
    await ctx.hop("c-booking-pport", "approved", { back: true, ms: 160 });
  } else {
    await ctx.hop("c-booking-pay", "approved", { back: true, ms: 200 });
  }
}

async function save(ctx: RunContext, order: Order): Promise<void> {
  seats.get(order.seat)!.sold = true;
  switch (ctx.variant) {
    case "inverted":
      await ctx.hop("c-booking-oport", `save order ${order.id}`, { ms: 160 });
      await ctx.hop("c-oport-orders", `save order ${order.id}`, { ms: 140 });
      await ctx.hop("c-orders-db", "INSERT order", { ms: 300 });
      ctx.mark("db", `${sold()} of ${TOTAL} sold`);
      await ctx.hop("c-orders-db", "1 row", { back: true, ms: 300 });
      await ctx.hop("c-oport-orders", "saved", { back: true, ms: 140 });
      await ctx.hop("c-booking-oport", "saved", { back: true, ms: 160 });
      break;
    case "slices":
      await ctx.hop("c-booking-db", "INSERT order", { ms: 340 });
      ctx.mark("db", `${sold()} of ${TOTAL} sold`);
      await ctx.hop("c-booking-db", "1 row", { back: true, ms: 340 });
      break;
    default:
      await ctx.hop("c-booking-orders", `save order ${order.id}`, { ms: 200 });
      await ctx.hop("c-orders-db", "INSERT order", { ms: 300 });
      ctx.mark("db", `${sold()} of ${TOTAL} sold`);
      await ctx.hop("c-orders-db", "1 row", { back: true, ms: 300 });
      await ctx.hop("c-booking-orders", "saved", { back: true, ms: 200 });
  }
}

async function buy(ctx: RunContext): Promise<void> {
  if (sold() === TOTAL) reset();
  const target = pick();
  await ctx.hop("c-client-api", `POST /orders  seat ${target.id}`, { ms: 420 });
  await ctx.hop("c-api-booking", `buy ${target.id}`, { ms: 200 });
  const seat = await load(ctx, target.id);
  await ctx.hop("c-booking-order", `place order, ${seat.id}`, { ms: 180 });
  let order: Order;
  try {
    order = Order.place(nextOrder, seat);
  } catch (err) {
    if (!(err instanceof SeatTaken)) throw err;
    await ctx.hop("c-booking-order", "seat taken", { back: true, ms: 180, tone: "fail" });
    await ctx.hop("c-api-booking", "rejected", { back: true, ms: 200, tone: "fail" });
    await ctx.hop("c-client-api", "409 Conflict", { back: true, ms: 420, tone: "fail" });
    return;
  }
  nextOrder += 1;
  await ctx.hop("c-booking-order", `order ${order.id}`, { back: true, ms: 180 });
  await charge(ctx);
  await save(ctx, order);
  await ctx.hop("c-api-booking", `order ${order.id}`, { back: true, ms: 200 });
  await ctx.hop("c-client-api", "201 Created", { back: true, ms: 420, tone: "ok" });
  ctx.mark("client", `seat ${order.seat}`, "ok");
}

async function seatMap(ctx: RunContext): Promise<void> {
  const rows = `${TOTAL} rows`;
  await ctx.hop("c-client-api", "GET /seat-map", { ms: 420 });
  switch (ctx.variant) {
    case "strict":
      await ctx.hop("c-api-booking", "seat map", { ms: 200 });
      await ctx.hop("c-booking-orders", "all seats", { ms: 200 });
      await ctx.hop("c-orders-db", "SELECT seats", { ms: 300 });
      await ctx.hop("c-orders-db", rows, { back: true, ms: 300 });
      await ctx.hop("c-booking-orders", rows, { back: true, ms: 200 });
      await ctx.hop("c-api-booking", rows, { back: true, ms: 200 });
      break;
    case "relaxed":
      await ctx.hop("c-api-orders", "all seats", { ms: 260 });
      await ctx.hop("c-orders-db", "SELECT seats", { ms: 300 });
      await ctx.hop("c-orders-db", rows, { back: true, ms: 300 });
      await ctx.hop("c-api-orders", rows, { back: true, ms: 260 });
      break;
    case "inverted":
      await ctx.hop("c-api-booking", "seat map", { ms: 200 });
      await ctx.hop("c-booking-oport", "all seats", { ms: 160 });
      await ctx.hop("c-oport-orders", "all seats", { ms: 140 });
      await ctx.hop("c-orders-db", "SELECT seats", { ms: 300 });
      await ctx.hop("c-orders-db", rows, { back: true, ms: 300 });
      await ctx.hop("c-oport-orders", `${TOTAL} Seat objects`, { back: true, ms: 140 });
      await ctx.hop("c-booking-oport", `${TOTAL} Seat objects`, { back: true, ms: 160 });
      await ctx.hop("c-api-booking", "seat map", { back: true, ms: 200 });
      break;
    default:
      await ctx.hop("c-api-map", "seat map", { ms: 200 });
      await ctx.hop("c-map-db", "SELECT seat map", { ms: 340 });
      await ctx.hop("c-map-db", rows, { back: true, ms: 340 });
      await ctx.hop("c-api-map", "seat map", { back: true, ms: 200 });
  }
  await ctx.hop("c-client-api", "200 OK", { back: true, ms: 420, tone: "ok" });
  ctx.mark("client", `${sold()} of ${TOTAL} taken`, "read");
}

export const runtime: BlueprintRuntime = {
  scenarios: { buy, map: seatMap },
  reset,
  marks: () => ({ db: `${sold()} of ${TOTAL} sold` }),
};
