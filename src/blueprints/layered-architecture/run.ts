import type { BlueprintRuntime, RunContext, Tone } from "../kit/types";
import { Order, PRICE, SeatTaken, TOTAL, VARIANTS, World, mapSteps, type Seat, type VariantId } from "./model";
import { view } from "./view";

const worlds = new Map<VariantId, World>(VARIANTS.map((v) => [v, new World(v)]));

const NEAR = 260;
const FAR = 340;

interface Path {
  readonly down: readonly string[];
  readonly db: string;
}

const ORDERS: Readonly<Record<VariantId, Path>> = {
  strict: { down: ["c-booking-orders"], db: "c-orders-db" },
  relaxed: { down: ["c-booking-orders"], db: "c-orders-db" },
  inverted: { down: ["c-booking-oport", "c-oport-orders"], db: "c-orders-db" },
  slices: { down: [], db: "c-booking-db" },
};

async function through(ctx: RunContext, arrows: readonly string[], label: string, carry: string, tone: Tone, back = false): Promise<void> {
  for (const arrow of back ? [...arrows].reverse() : arrows) await ctx.hop(arrow, label, { ms: NEAR, tone, carry, back });
}

const stateOf = (seat: Seat): string => (seat.sold ? "sold" : "free");

async function load(ctx: RunContext, w: World, id: string): Promise<Seat> {
  const { down, db } = ORDERS[w.variant];
  w.step("load", { text: w.variant === "slices" ? `SELECT seat ${id}` : `load seat ${id}`, state: "running" });
  await through(ctx, down, `load seat ${id}`, `seat(${id})`, "read");
  const statement = { call: `seat(${id})`, sql: `SELECT * FROM seats WHERE id = '${id}'`, rows: "" };
  w.statements.push(statement);
  await ctx.hop(db, `SELECT seat ${id}`, { ms: FAR, tone: "read", carry: "SELECT" });
  const seat = w.db.select(id);
  await ctx.hop(db, `1 row, ${stateOf(seat)}`, { back: true, ms: FAR, tone: "read", carry: `('${id}', ${seat.sold})` });
  statement.rows = "1 row";
  await through(ctx, down, `seat ${id}, ${stateOf(seat)}`, `Seat ${id}, ${stateOf(seat)}`, "read", true);
  w.step("load", { result: w.variant === "slices" ? stateOf(seat) : `Seat ${id}, ${stateOf(seat)}`, state: "done" });
  return seat;
}

async function place(ctx: RunContext, w: World, seat: Seat): Promise<Order | null> {
  w.step("place", { state: "running" });
  await ctx.hop("c-booking-order", `place an order for ${seat.id}`, { ms: NEAR, tone: "write", carry: `place(Seat ${seat.id})` });
  w.asked = seat;
  try {
    w.placed = Order.place(w.newOrder(), seat);
  } catch (error) {
    if (!(error instanceof SeatTaken)) throw error;
    w.refused = true;
    ctx.mark("order", "refused", "fail");
    await ctx.hop("c-booking-order", "seat taken", { back: true, ms: NEAR, tone: "fail", carry: "SeatTaken" });
    w.step("place", { result: "SeatTaken", state: "failed" });
    return null;
  }
  await ctx.hop("c-booking-order", `order ${w.placed.id}`, { back: true, ms: NEAR, tone: "write", carry: `Order ${w.placed.id}` });
  w.step("place", { result: `Order ${w.placed.id}`, state: "done" });
  return w.placed;
}

async function charge(ctx: RunContext, w: World): Promise<void> {
  const down = w.variant === "inverted" ? ["c-booking-pport", "c-pport-pay"] : ["c-booking-pay"];
  w.step("charge", { text: `charge ${PRICE}`, state: "running" });
  await through(ctx, down, `charge ${PRICE}`, `charge(${PRICE})`, "write");
  w.charge = { amount: PRICE, answer: "" };
  await ctx.hop("c-pay-psp", `POST /charges, ${PRICE}`, { ms: 420, tone: "write", carry: "POST /charges" });
  await ctx.hop("c-pay-psp", "approved", { back: true, ms: 420, tone: "ok", carry: "approved" });
  w.charge.answer = "approved";
  await through(ctx, down, "approved", "approved", "ok", true);
  w.step("charge", { result: "approved", state: "done" });
}

async function save(ctx: RunContext, w: World, order: Order): Promise<void> {
  const { down, db } = ORDERS[w.variant];
  w.step("save", { text: w.variant === "slices" ? "INSERT order" : `save order ${order.id}`, state: "running" });
  await through(ctx, down, `save order ${order.id}`, `save(Order ${order.id})`, "write");
  const statement = { call: "save(order)", sql: "INSERT INTO orders VALUES (...)", rows: "" };
  w.statements.push(statement);
  await ctx.hop(db, `INSERT order ${order.id}`, { ms: FAR, tone: "write", carry: `INSERT ${order.id}` });
  w.db.insert(order);
  await ctx.hop(db, "1 row", { back: true, ms: FAR, tone: "write", carry: "1 row" });
  statement.rows = "1 row";
  await through(ctx, down, "saved", "saved", "write", true);
  w.step("save", { result: w.variant === "slices" ? "1 row" : "saved", state: "done" });
}

function begin(ctx: RunContext): World {
  const v = ctx.variant as VariantId;
  const w = new World(v);
  worlds.set(v, w);
  ctx.mark("client", "");
  for (const piece of ["booking", "map", "order"]) ctx.mark(piece, "");
  return w;
}

async function answer(ctx: RunContext, w: World, status: string, body: string, tone: Tone): Promise<void> {
  w.response = body ? `${status} ${body}` : status;
  w.outcome = tone;
  await ctx.hop("c-client-api", w.response, { back: true, ms: 420, tone, carry: status });
}

async function purchase(ctx: RunContext, w: World, target: Seat): Promise<void> {
  const body = `{"seat":"${target.id}"}`;
  await ctx.hop("c-client-api", `POST /orders ${body}`, { ms: 420, tone: "write", carry: body });
  w.request = `POST /orders ${body}`;
  w.call = `buy(${target.id})`;
  await ctx.hop("c-api-booking", `buy seat ${target.id}`, { ms: NEAR, tone: "write", carry: w.call });
  w.operation = w.call;
  ctx.mark("booking", w.call, "write");
  const order = await place(ctx, w, await load(ctx, w, target.id));
  if (!order) {
    await ctx.hop("c-api-booking", "seat taken", { back: true, ms: NEAR, tone: "fail", carry: "SeatTaken" });
    w.result = "SeatTaken";
    await answer(ctx, w, "409 Conflict", "", "fail");
    ctx.mark("client", `409, seat ${target.id} is sold`, "fail");
    return;
  }
  await charge(ctx, w);
  await save(ctx, w, order);
  await ctx.hop("c-api-booking", `order ${order.id}`, { back: true, ms: NEAR, tone: "write", carry: `Order ${order.id}` });
  w.result = `Order ${order.id}`;
  await answer(ctx, w, "201", `{"order":${order.id}}`, "ok");
  ctx.mark("client", `order ${order.id}, seat ${order.seat}`, "ok");
}

const MAP: Readonly<Record<VariantId, { readonly api: string | null; readonly down: readonly string[]; readonly db: string }>> = {
  strict: { api: "c-api-booking", down: ["c-booking-orders"], db: "c-orders-db" },
  relaxed: { api: null, down: ["c-api-orders"], db: "c-orders-db" },
  inverted: { api: "c-api-booking", down: ["c-booking-oport", "c-oport-orders"], db: "c-orders-db" },
  slices: { api: "c-api-map", down: [], db: "c-map-db" },
};

async function seatMap(ctx: RunContext): Promise<void> {
  const w = begin(ctx);
  const { api, down, db } = MAP[w.variant];
  const sliced = w.variant === "slices";
  const steps = sliced ? w.mapSteps : api ? mapSteps(w.variant) : null;
  await ctx.hop("c-client-api", "GET /seat-map", { ms: 420, tone: "read", carry: "GET /seat-map" });
  w.request = "GET /seat-map";
  w.call = api ? "seatMap()" : "all()";
  if (api) {
    await ctx.hop(api, "seat map", { ms: NEAR, tone: "read", carry: "seatMap()" });
    if (!sliced && steps) {
      w.operation = "seatMap()";
      ctx.mark("booking", "seatMap()", "read");
      w.steps = steps;
    }
    if (sliced) ctx.mark("map", "seatMap()", "read");
    if (steps) w.step("load", { state: "running" }, steps);
  }
  await through(ctx, down, "all seats", "all()", "read");
  const statement = { call: "all()", sql: "SELECT * FROM seats", rows: "" };
  w.statements.push(statement);
  await ctx.hop(db, "SELECT seats", { ms: FAR, tone: "read", carry: "SELECT" });
  const seats = w.db.selectAll();
  await ctx.hop(db, `${TOTAL} rows`, { back: true, ms: FAR, tone: "read", carry: `${TOTAL} rows` });
  statement.rows = `${TOTAL} rows`;
  await through(ctx, down, `${TOTAL} seats`, `${TOTAL} Seat objects`, "read", true);
  if (steps) w.step("load", { result: sliced ? `${TOTAL} rows` : `${TOTAL} Seat objects`, state: "done" }, steps);
  if (steps && !sliced) w.step("return", { result: "unchanged", state: "done" }, steps);
  w.sent = seats;
  if (api) await ctx.hop(api, `${TOTAL} seats`, { back: true, ms: NEAR, tone: "read", carry: `${TOTAL} seats` });
  w.result = `${TOTAL} seats`;
  await answer(ctx, w, "200", `[${TOTAL} seats]`, "ok");
  ctx.mark("client", `${seats.filter((s) => !s.sold).length} of ${TOTAL} seats free`, "ok");
}

export const runtime: BlueprintRuntime = {
  scenarios: {
    buy: (ctx) => {
      const w = begin(ctx);
      return purchase(ctx, w, w.free());
    },
    taken: (ctx) => {
      const w = begin(ctx);
      return purchase(ctx, w, w.taken());
    },
    map: seatMap,
  },
  marks: (variant): Readonly<Record<string, string>> => (variant === "slices" ? { refund: "refund()" } : {}),
  view: (variant) => view(worlds.get(variant as VariantId) ?? new World(variant as VariantId)),
};
