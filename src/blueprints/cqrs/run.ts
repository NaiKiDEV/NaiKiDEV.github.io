import type { BlueprintRuntime, RunContext } from "../kit/types";

const ROWS = ["A", "B", "C", "D", "E"];
const PER_ROW = 8;
const TOTAL = ROWS.length * PER_ROW;
const SEATS = ROWS.flatMap((row) => Array.from({ length: PER_ROW }, (_, i) => `${row}${i + 1}`));
const FIRST_PICK = SEATS.indexOf("B7");
const POLL_MS = 700;
const REPLAY_BATCH = 5;

type Variant = "one-model" | "split" | "same-tx" | "read-store" | "sourced";

const VARIANTS: readonly Variant[] = ["one-model", "split", "same-tx", "read-store", "sourced"];
const hasReadModel = (v: Variant): boolean => v === "same-tx" || v === "read-store" || v === "sourced";
const isAsync = (v: Variant): boolean => v === "read-store" || v === "sourced";

class SeatTaken extends Error {}
class VersionConflict extends Error {}

interface SeatSold {
  type: "SeatSold";
  seq: number;
  order: number;
  seat: string;
}

interface Seat {
  id: string;
  sold: boolean;
  version: number;
}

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

interface World {
  tables: Map<string, number | null>;

  log: SeatSold[];

  outbox: SeatSold[];

  read: Map<string, boolean>;

  projected: number;

  view: Map<string, boolean>;
  nextOrder: number;
  nextSeq: number;
}

function seed(): World {
  const sold = SEATS.filter((_, i) => (i + 1) % 3 === 2);
  const first = 1041 - sold.length;
  const tables = new Map<string, number | null>(SEATS.map((s) => [s, null]));
  const log: SeatSold[] = sold.map((seat, i) => ({ type: "SeatSold", seq: i + 1, order: first + i, seat }));
  for (const e of log) tables.set(e.seat, e.order);
  const read = new Map(SEATS.map((s) => [s, tables.get(s) !== null]));
  return {
    tables,
    log,
    outbox: [],
    read,
    projected: log.length,
    view: new Map(read),
    nextOrder: 1041,
    nextSeq: log.length + 1,
  };
}

const worlds = new Map<Variant, World>();
function reset(): void {
  for (const v of VARIANTS) worlds.set(v, seed());
}
reset();

const world = (v: Variant): World => worlds.get(v)!;

function seatOnWrite(v: Variant, w: World, id: string): Seat {
  if (v === "sourced") {
    const stream = w.log.filter((e) => e.seat === id);
    return { id, sold: stream.some((e) => e.type === "SeatSold"), version: stream.length };
  }
  return { id, sold: w.tables.get(id) !== null, version: 0 };
}

function writeState(v: Variant, w: World): Map<string, boolean> {
  return new Map(SEATS.map((s) => [s, seatOnWrite(v, w, s).sold]));
}

const count = (m: Map<string, boolean>): number => [...m.values()].filter(Boolean).length;
const writeSold = (v: Variant, w: World): number => count(writeState(v, w));
const behind = (v: Variant, w: World): number => (v === "read-store" ? w.outbox.length : w.log.length - w.projected);

function writeMark(v: Variant, w: World): string {
  return v === "sourced" ? `${w.log.length} events` : `${writeSold(v, w)} of ${TOTAL} sold`;
}
const readMark = (w: World): string => `${count(w.read)} of ${TOTAL} sold`;
function lagMark(v: Variant, w: World): string {
  const n = behind(v, w);
  return n === 0 ? "caught up" : `${n} event${n === 1 ? "" : "s"} behind`;
}

function pick(w: World): string | null {
  for (let i = 0; i < SEATS.length; i++) {
    const id = SEATS[(FIRST_PICK + i) % SEATS.length]!;
    if (!w.view.get(id)) return id;
  }
  return null;
}

async function load(ctx: RunContext, v: Variant, w: World, id: string): Promise<Seat> {
  if (v === "sourced") {
    await ctx.hop("c-cmd-repo", `load seat ${id}`, { ms: 200 });
    await ctx.hop("c-repo-db", `read the stream of ${id}`, { ms: 300 });
    const seat = seatOnWrite(v, w, id);
    await ctx.hop("c-repo-db", `${seat.version} event${seat.version === 1 ? "" : "s"}`, { back: true, ms: 300 });
    await ctx.hop("c-cmd-repo", `replayed, ${id} ${seat.sold ? "sold" : "free"} at version ${seat.version}`, { back: true, ms: 200 });
    return seat;
  }
  await ctx.hop("c-cmd-repo", `load seat ${id}`, { ms: 200 });
  await ctx.hop("c-repo-db", `SELECT seat ${id}`, { ms: 300 });
  const seat = seatOnWrite(v, w, id);
  await ctx.hop("c-repo-db", seat.sold ? "sold" : "free", { back: true, ms: 300 });
  await ctx.hop("c-cmd-repo", `seat ${id}`, { back: true, ms: 200 });
  return seat;
}

async function save(ctx: RunContext, v: Variant, w: World, order: Order, loaded: Seat): Promise<void> {
  await ctx.hop("c-cmd-repo", `save order ${order.id}`, { ms: 200 });
  switch (v) {
    case "sourced": {
      await ctx.hop("c-repo-db", `append ${order.seat} sold, expects version ${loaded.version}`, { ms: 300 });
      const current = seatOnWrite(v, w, order.seat).version;
      if (current !== loaded.version) throw new VersionConflict(order.seat);
      w.log.push({ type: "SeatSold", seq: w.nextSeq++, order: order.id, seat: order.seat });
      ctx.mark("db", writeMark(v, w), "write");
      ctx.mark("projector", lagMark(v, w), "event");
      await ctx.hop("c-repo-db", `version ${loaded.version + 1}`, { back: true, ms: 300 });
      break;
    }
    case "read-store": {
      await ctx.hop("c-repo-db", "INSERT order and outbox row", { ms: 300 });
      w.tables.set(order.seat, order.id);
      w.outbox.push({ type: "SeatSold", seq: w.nextSeq++, order: order.id, seat: order.seat });
      ctx.mark("db", writeMark(v, w), "write");
      ctx.mark("projector", lagMark(v, w), "event");
      await ctx.hop("c-repo-db", "COMMIT", { back: true, ms: 300 });
      break;
    }
    case "same-tx": {
      await ctx.hop("c-repo-db", "BEGIN, INSERT order", { ms: 300 });
      await ctx.hop("c-repo-read", `UPDATE ${order.seat} in read table`, { ms: 300 });
      await ctx.hop("c-repo-read", "1 row", { back: true, ms: 300 });
      await ctx.hop("c-repo-db", "COMMIT", { ms: 300 });
      w.tables.set(order.seat, order.id);
      w.read.set(order.seat, true);
      ctx.mark("db", writeMark(v, w), "write");
      ctx.mark("readdb", readMark(w), "write");
      await ctx.hop("c-repo-db", "committed", { back: true, ms: 300 });
      break;
    }
    default: {
      await ctx.hop("c-repo-db", "INSERT order", { ms: 300 });
      w.tables.set(order.seat, order.id);
      ctx.mark("db", writeMark(v, w), "write");
      await ctx.hop("c-repo-db", "1 row", { back: true, ms: 300 });
    }
  }
  await ctx.hop("c-cmd-repo", "saved", { back: true, ms: 200 });
}

async function purchase(ctx: RunContext, v: Variant): Promise<Order | null> {
  let w = world(v);
  if (writeSold(v, w) === TOTAL) {
    worlds.set(v, seed());
    w = world(v);
  }
  const id = pick(w);
  if (!id) return null;
  await ctx.hop("c-client-api", `POST /orders  seat ${id}`, { ms: 420 });
  await ctx.hop("c-api-cmd", `buy ${id}`, { ms: 200 });
  const seat = await load(ctx, v, w, id);
  await ctx.hop("c-cmd-order", `place order, ${id}`, { ms: 180 });
  let order: Order;
  try {
    order = Order.place(w.nextOrder, seat);
  } catch (err) {
    if (!(err instanceof SeatTaken)) throw err;
    await ctx.hop("c-cmd-order", "seat taken", { back: true, ms: 180, tone: "fail" });
    await ctx.hop("c-api-cmd", "rejected", { back: true, ms: 200, tone: "fail" });
    await ctx.hop("c-client-api", `409 Conflict  ${id} already sold`, { back: true, ms: 420, tone: "fail" });
    w.view.set(id, true);
    ctx.note(`the app showed ${id} free from a stale map`, "fail");
    ctx.mark("client", `${id} already sold`, "fail");
    return null;
  }
  w.nextOrder += 1;
  await ctx.hop("c-cmd-order", `order ${order.id}`, { back: true, ms: 180 });
  try {
    await save(ctx, v, w, order, seat);
  } catch (err) {
    if (!(err instanceof VersionConflict)) throw err;
    await ctx.hop("c-repo-db", "version conflict", { back: true, ms: 300, tone: "fail" });
    await ctx.hop("c-cmd-repo", "conflict", { back: true, ms: 200, tone: "fail" });
    await ctx.hop("c-api-cmd", "rejected", { back: true, ms: 200, tone: "fail" });
    await ctx.hop("c-client-api", "409 Conflict", { back: true, ms: 420, tone: "fail" });
    return null;
  }
  await ctx.hop("c-api-cmd", `order ${order.id}, ${order.seat} sold`, { back: true, ms: 200 });
  await ctx.hop("c-client-api", `201 Created  order ${order.id}, ${order.seat} sold`, { back: true, ms: 420, tone: "ok" });
  w.view.set(order.seat, true);
  ctx.mark("client", `order ${order.id}, ${order.seat} sold`, "ok");
  return order;
}

async function project(ctx: RunContext, v: Variant): Promise<void> {
  const w = world(v);
  if (!isAsync(v) || behind(v, w) === 0) return;
  await ctx.wait(POLL_MS);
  while (behind(v, w) > 0) {
    const batch = v === "read-store" ? w.outbox.slice() : w.log.filter((e) => e.seq > w.projected);
    const seats = batch.map((e) => e.seat).join(", ");
    const from = v === "read-store" ? "from the outbox" : `after event ${w.projected}`;
    await ctx.hop("e-db-proj", `${seats} sold, ${from}`, { tone: "event", ms: 380 });
    await ctx.hop("c-proj-read", `set ${seats} sold`, { tone: "event", ms: 320 });
    for (const e of batch) w.read.set(e.seat, true);
    ctx.mark("readdb", readMark(w), "event");
    if (v === "read-store") {
      await ctx.hop("c-proj-db", `mark outbox row${batch.length === 1 ? "" : "s"} done`, { tone: "event", ms: 320 });
      w.outbox = w.outbox.filter((e) => !batch.includes(e));
    } else {
      w.projected = batch[batch.length - 1]!.seq;
    }
    ctx.mark("projector", lagMark(v, w), "ok");
  }
}

async function readMap(ctx: RunContext, v: Variant, bought?: string): Promise<void> {
  const w = world(v);
  await ctx.hop("c-client-api", "GET /seat-map", { ms: 420, tone: "read" });
  let snapshot: Map<string, boolean>;
  switch (v) {
    case "one-model":
      await ctx.hop("c-api-cmd", "seat map", { ms: 200, tone: "read" });
      await ctx.hop("c-cmd-repo", "all seats", { ms: 200, tone: "read" });
      await ctx.hop("c-repo-db", "SELECT seats JOIN orders", { ms: 300, tone: "read" });
      snapshot = writeState(v, w);
      await ctx.hop("c-repo-db", `${TOTAL} rows`, { back: true, ms: 300, tone: "read" });
      await ctx.hop("c-cmd-repo", `${TOTAL} Seat entities`, { back: true, ms: 200, tone: "read" });
      await ctx.hop("c-api-cmd", "mapped to seat map", { back: true, ms: 200, tone: "read" });
      break;
    case "split":
      await ctx.hop("c-api-query", "seat map", { ms: 200, tone: "read" });
      await ctx.hop("c-query-db", "SELECT id, sold FROM seats", { ms: 300, tone: "read" });
      snapshot = writeState(v, w);
      await ctx.hop("c-query-db", `${TOTAL} rows`, { back: true, ms: 300, tone: "read" });
      await ctx.hop("c-api-query", "flat seat map", { back: true, ms: 200, tone: "read" });
      break;
    default:
      await ctx.hop("c-api-query", "seat map", { ms: 200, tone: "read" });
      await ctx.hop("c-query-read", v === "same-tx" ? "SELECT all rows" : "GET seat map", { ms: 300, tone: "read" });
      snapshot = new Map(w.read);
      await ctx.hop("c-query-read", v === "same-tx" ? `${TOTAL} rows` : "1 document", { back: true, ms: 300, tone: "read" });
      await ctx.hop("c-api-query", "flat seat map", { back: true, ms: 200, tone: "read" });
  }
  const stale = bought !== undefined && !snapshot.get(bought);
  await ctx.hop("c-client-api", "200 OK", { back: true, ms: 420, tone: stale ? "fail" : "ok" });
  w.view = new Map(snapshot);
  const taken = `${count(snapshot)} of ${TOTAL} taken`;
  if (bought === undefined) {
    ctx.mark("client", taken, "read");
    return;
  }
  if (stale) {
    ctx.note(`map shows ${bought} free, the write side has it sold`, "fail");
    ctx.mark("client", `${count(snapshot)} taken, ${bought} free`, "fail");
  } else {
    ctx.mark("client", `${count(snapshot)} taken, ${bought} sold`, "ok");
  }
}

async function buy(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const order = await purchase(ctx, v);
  if (order) await project(ctx, v);
}

async function seatMap(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  await Promise.all([readMap(ctx, v), project(ctx, v)]);
}

async function buyThenMap(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const order = await purchase(ctx, v);
  if (!order) return;
  await Promise.all([readMap(ctx, v, order.seat), project(ctx, v)]);
}

async function rebuild(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const w = world(v);
  if (!hasReadModel(v)) {
    ctx.note("no read model: the seat map is queried from the write tables", "read");
    ctx.mark("db", writeMark(v, w), "read");
    return;
  }
  if (v === "same-tx") {
    await ctx.hop("c-db-read", "refill read table from seats", { ms: 600 });
    w.read = writeState(v, w);
    ctx.mark("readdb", readMark(w), "event");
    await ctx.hop("c-db-read", `${TOTAL} rows, one transaction`, { back: true, ms: 600 });
    return;
  }
  const next = new Map(SEATS.map((s) => [s, false]));
  if (v === "read-store") {
    ctx.note("outbox rows are gone once done, so the rebuild reads the write tables", "event");
    await ctx.hop("c-proj-db", "SELECT id, sold FROM seats", { ms: 360 });
    const rows = writeState(v, w);
    await ctx.hop("c-proj-db", `${TOTAL} rows`, { back: true, ms: 360 });
    for (const [s, sold] of rows) next.set(s, sold);
    await ctx.hop("c-proj-read", `write ${TOTAL} rows to a new table`, { ms: 320 });
    ctx.mark("projector", `new table, ${count(next)} sold`, "event");
  } else {
    const upTo = w.log.length;
    ctx.mark("projector", `replayed 0 of ${upTo}`, "event");
    for (let i = 0; i < upTo; i += REPLAY_BATCH) {
      const batch = w.log.slice(i, Math.min(i + REPLAY_BATCH, upTo));
      const first = batch[0]!.seq;
      const last = batch[batch.length - 1]!.seq;
      await ctx.hop("e-db-proj", `events ${first} to ${last}`, { ms: 360 });
      for (const e of batch) next.set(e.seat, true);
      await ctx.hop("c-proj-read", `${batch.length} seats to the new table`, { ms: 300 });
      ctx.mark("projector", `replayed ${last} of ${upTo}`, "event");
    }
    w.projected = w.log[upTo - 1]?.seq ?? 0;
  }
  await ctx.hop("c-proj-read", "switch queries to the new table", { ms: 320 });
  w.read = next;
  ctx.mark("readdb", readMark(w), "ok");
  ctx.mark("projector", lagMark(v, w), "ok");
  await project(ctx, v);
}

export const runtime: BlueprintRuntime = {
  scenarios: { buy, map: seatMap, "buy-map": buyThenMap, rebuild },
  reset,
  marks: (variant) => {
    const v = variant as Variant;
    const w = world(v);
    if (!w) return {};
    const out: Record<string, string> = { db: writeMark(v, w) };
    if (hasReadModel(v)) out.readdb = readMark(w);
    if (isAsync(v)) out.projector = lagMark(v, w);
    return out;
  },
};
