import type { BlueprintRuntime, HopOptions, RunContext } from "../kit/types";
import { POLL_MS, REPLAY_BATCH, SEATS, SeatMap, SeatTaken, TOTAL, VARIANTS, World, isAsync, plural, type Order, type SeatRow, type SeatSold, type VariantId } from "./model";
import { view } from "./view";

const NET = 400;
const CALL = 200;
const DB = 280;
const RULE = 180;
const EVENT = 400;
const CLERK = 2;
const ALL: ReadonlySet<string> = new Set(SEATS);

interface Run {
  readonly ctx: RunContext;
  readonly w: World;
  readonly tasks: Promise<void>[];
}

const worlds = new Map<VariantId, World>(VARIANTS.map((v) => [v, new World(v)]));

function timed(ctx: RunContext, w: World): RunContext {
  const pass = async (ms: number, step: Promise<void>): Promise<void> => {
    const end = w.now + ms;
    await step;
    w.now = end;
  };
  return {
    ...ctx,
    hop: (arrow, label, options) => pass(options?.ms ?? NET, ctx.hop(arrow, label, options)),
    wait: (ms) => pass(ms, ctx.wait(ms)),
  };
}

function paint(run: Run): void {
  const tones = run.w.tones();
  for (const [piece, text] of Object.entries(run.w.marks())) run.ctx.mark(piece, text, tones[piece]);
}

async function start(raw: RunContext): Promise<Run> {
  await raw.wait(0);
  const v = raw.variant as VariantId;
  const w = new World(v);
  worlds.set(v, w);
  const run = { ctx: timed(raw, w), w, tasks: [] };
  paint(run);
  return run;
}

const reply = (ms: number, carry?: string, tone?: HopOptions["tone"]): HopOptions => ({ back: true, ms, carry, tone });

async function load(run: Run, seat: string): Promise<SeatRow> {
  const { ctx, w } = run;
  const sourced = w.variant === "sourced";
  await ctx.hop("c-cmd-repo", `load seat ${seat}`, { ms: CALL, tone: "write", carry: `load ${seat}` });
  await ctx.hop("c-repo-db", sourced ? `read the stream of ${seat}` : `read the row of ${seat}`, { ms: DB, tone: "write", carry: sourced ? `stream ${seat}` : `seat ${seat}` });
  const row = w.load(seat);
  w.take(new Set([seat]), "write");
  w.built = null;
  const found = sourced ? plural(row.version, "event") : row.order === null ? "free" : "sold";
  await ctx.hop("c-repo-db", `${found}, version ${row.version}`, reply(DB, found, "write"));
  w.tx = { loaded: row, order: null, state: "loaded", sent: false, position: null };
  await ctx.hop("c-cmd-repo", `seat ${seat} at version ${row.version}`, reply(CALL, undefined, "write"));
  return row;
}

async function save(run: Run, order: Order, loaded: SeatRow): Promise<void> {
  const { ctx, w } = run;
  const v = w.variant;
  const tx = w.tx!;
  tx.order = order;
  tx.state = "open";
  await ctx.hop("c-cmd-repo", `save order ${order.id}`, { ms: CALL, tone: "write", carry: `save ${order.id}` });
  if (v === "same-tx") {
    await ctx.hop("c-repo-db", `begin, insert order ${order.id}, update seat ${order.seat}`, { ms: DB, tone: "write", carry: "2 rows" });
    tx.sent = true;
    await ctx.hop("c-repo-read", `update ${order.seat} in the read table`, { ms: DB, tone: "write", carry: "1 row" });
    w.refill = w.read.copy();
    w.refill.markSold(order.seat);
    await ctx.hop("c-repo-read", "updated, not committed", reply(DB, undefined, "write"));
    await ctx.hop("c-repo-db", "commit both tables", { ms: DB, tone: "write", carry: "commit" });
    w.commit(order, loaded.version, CLERK);
    w.read = w.refill;
    w.refill = null;
  } else {
    const what = { sourced: "append 1 event", "read-store": "3 rows, commit", split: "2 rows, commit", "one-model": "2 rows, commit" }[v];
    const label = v === "sourced" ? `append the sale of ${order.seat} if the stream is at version ${loaded.version}` : `insert order ${order.id}, update seat ${order.seat}${v === "read-store" ? ", insert the outbox row" : ""}, commit`;
    await ctx.hop("c-repo-db", label, { ms: DB, tone: "write", carry: what });
    w.commit(order, loaded.version, CLERK);
  }
  tx.state = "saved";
  tx.sent = true;
  w.sale = { order: order.id, seat: order.seat };
  if (isAsync(v)) {
    tx.position = w.head;
    w.written.push({ t: w.now, position: w.head });
    run.tasks.push(project(run));
  }
  paint(run);
  await ctx.hop("c-repo-db", v === "sourced" ? `stored at position ${w.head}` : "committed", reply(DB, v === "sourced" ? `position ${w.head}` : "committed", "write"));
  await ctx.hop("c-cmd-repo", "saved", reply(CALL, undefined, "write"));
}

async function sell(run: Run): Promise<boolean> {
  const { ctx, w } = run;
  const seat = w.pick();
  const request = w.ask(`sell ${seat}`);
  await ctx.hop("c-client-api", `sell seat ${seat}`, { ms: NET, tone: "write", carry: `sell ${seat}` });
  await ctx.hop("c-api-cmd", `sell seat ${seat}`, { ms: CALL, tone: "write" });
  const loaded = await load(run, seat);
  await ctx.hop("c-cmd-order", `can ${seat} be sold?`, { ms: RULE, tone: "write", carry: `sell ${seat}` });
  let order: Order;
  try {
    order = w.place(loaded);
  } catch (error) {
    if (!(error instanceof SeatTaken)) throw error;
    w.tx!.state = "refused";
    ctx.mark("order", "", "fail");
    await ctx.hop("c-cmd-order", `refused, ${seat} is sold`, reply(RULE, "sold", "fail"));
    await ctx.hop("c-api-cmd", "refused", reply(CALL, undefined, "fail"));
    await ctx.hop("c-client-api", `409 Conflict, ${seat} is already sold`, reply(NET, "409 Conflict", "fail"));
    request.reply = `409 ${seat} sold`;
    request.tone = "fail";
    ctx.mark("client", "");
    w.screen?.markSold(seat);
    return false;
  }
  await ctx.hop("c-cmd-order", `order ${order.id}`, reply(RULE, `order ${order.id}`, "write"));
  await save(run, order, loaded);
  const at = isAsync(w.variant) ? `, position ${w.head}` : "";
  await ctx.hop("c-api-cmd", `order ${order.id}, ${seat} sold${at}`, reply(CALL, undefined, "write"));
  await ctx.hop("c-client-api", `201 Created, order ${order.id}, ${seat} sold${at}`, reply(NET, at ? `201, position ${w.head}` : "201 Created", "ok"));
  request.reply = `201 order ${order.id}`;
  request.tone = "ok";
  w.screen?.markSold(seat);
  return true;
}

function apply(run: Run, map: SeatMap, batch: readonly SeatSold[]): void {
  for (const event of batch) map.markSold(event.seat);
  map.position = batch[batch.length - 1]!.position;
  if (map === run.w.read) run.w.applied.push({ t: run.w.now, position: map.position });
}

const seatsOf = (batch: readonly SeatSold[]): string => (batch.length === 1 ? `${batch[0]!.seat} sold` : plural(batch.length, "event"));

async function project(run: Run): Promise<void> {
  const { ctx, w } = run;
  await ctx.wait(POLL_MS);
  const batch = w.unprojected();
  if (batch.length === 0) return;
  await ctx.hop("e-db-proj", `${seatsOf(batch)}, position ${batch[batch.length - 1]!.position}`, { ms: EVENT, tone: "event", carry: seatsOf(batch) });
  await ctx.hop("c-proj-read", `set ${seatsOf(batch)}`, { ms: DB, tone: "event", carry: `set ${seatsOf(batch)}` });
  apply(run, w.read, batch);
  paint(run);
  if (w.variant !== "read-store") return;
  await ctx.hop("c-proj-db", `mark ${plural(batch.length, "outbox row")} done`, { ms: DB, tone: "event", carry: "mark done" });
  for (const row of w.outbox) if (batch.includes(row.event)) row.done = true;
}

async function query(run: Run, wants: number | null): Promise<SeatMap> {
  const { ctx, w } = run;
  if (w.variant === "one-model") {
    await ctx.hop("c-api-cmd", "the seat map", { ms: CALL, tone: "read" });
    await ctx.hop("c-cmd-repo", "load every seat", { ms: CALL, tone: "read", carry: "all seats" });
    await ctx.hop("c-repo-db", "read every seat with its order", { ms: DB, tone: "read", carry: `${TOTAL} seats` });
    w.take(ALL, "read");
    await ctx.hop("c-repo-db", `${TOTAL} seats and their orders`, reply(DB, `${TOTAL} seats, orders`, "read"));
    await ctx.hop("c-cmd-repo", `${TOTAL} seat objects`, reply(CALL, `${TOTAL} objects`, "read"));
    w.built = w.writeSide();
    await ctx.wait(700);
    await ctx.hop("c-api-cmd", "the seat map built from the objects", reply(CALL, undefined, "read"));
    return w.built;
  }
  await ctx.hop("c-api-query", wants === null ? "the seat map" : `the seat map at position ${wants} or later`, { ms: CALL, tone: "read" });
  if (w.variant === "split") {
    await ctx.hop("c-query-db", "seat, price and sold for every seat", { ms: DB, tone: "read", carry: "3 columns" });
    w.take(ALL, "read");
    await ctx.hop("c-query-db", `${TOTAL} rows`, reply(DB, `${TOTAL} rows`, "read"));
    w.built = w.writeSide();
    await ctx.wait(700);
    await ctx.hop("c-api-query", "the seat map", reply(CALL, undefined, "read"));
    return w.built;
  }
  const lookup = { wants, at: w.read.position, answer: null as SeatMap | null, waiting: false };
  w.lookup = lookup;
  const asked = w.now + DB;
  for (;;) {
    await ctx.hop("c-query-read", "read the seat map", { ms: DB, tone: "read", carry: "seat map" });
    lookup.at = w.read.position;
    if (wants === null || w.read.position >= wants) break;
    await ctx.hop("c-query-read", `the read store is at position ${w.read.position}`, reply(DB, `position ${w.read.position}`, "read"));
    lookup.waiting = true;
    await ctx.wait(300);
  }
  const answer = w.read.copy();
  if (isAsync(w.variant)) w.readings.push({ asked, t: w.now, position: w.read.position, stale: w.misses(answer) });
  await ctx.hop("c-query-read", `the seat map, ${answer.count} sold`, reply(DB, `${answer.count} sold`, "read"));
  lookup.waiting = false;
  lookup.answer = answer;
  await ctx.hop("c-api-query", "the seat map", reply(CALL, undefined, "read"));
  return answer;
}

async function openMap(run: Run, wants: number | null = null): Promise<void> {
  const { ctx, w } = run;
  const request = w.ask(wants === null ? "seat map" : `map at ${wants}`);
  await ctx.hop("c-client-api", wants === null ? "open the seat map" : `open the seat map at position ${wants} or later`, { ms: NET, tone: "read", carry: wants === null ? "seat map" : `seat map at ${wants}` });
  const answer = await query(run, wants);
  const stale = w.misses(answer);
  await ctx.hop("c-client-api", `200 OK, ${answer.count} of ${TOTAL} sold`, reply(NET, `200, ${answer.count} sold`, stale ? "fail" : "ok"));
  w.screen = answer.copy();
  request.reply = w.sale ? `200 ${w.sale.seat} ${stale ? "free" : "sold"}` : `200 ${answer.count} sold`;
  request.tone = stale ? "fail" : "read";
  if (stale) ctx.mark("client", `${w.sale!.seat} shown free`, "fail");
}

async function rebuildInPlace({ ctx, w }: Run): Promise<void> {
  await ctx.hop("c-db-read", "fill the read table again from orders and seats, in one transaction", { ms: 600, tone: "event", carry: `${TOTAL} rows` });
  w.refill = w.writeSide();
  await ctx.wait(500);
  await ctx.hop("c-db-read", "commit", reply(500, "commit", "event"));
  w.read = w.refill;
  w.refill = null;
  w.table += 1;
}

async function rebuildBeside({ ctx, w }: Run): Promise<void> {
  w.next = new SeatMap();
  const events = w.variant === "sourced" ? w.log : SEATS.filter((s) => w.load(s).order !== null).map((seat, i) => ({ position: i + 1, order: w.load(seat).order!, seat }));
  w.replayed.push({ t: w.now, position: 0 });
  if (w.variant === "read-store") {
    await ctx.hop("c-proj-db", "read every seat from the write tables", { ms: DB, tone: "event", carry: "all seats" });
    w.take(ALL, "read");
    await ctx.hop("c-proj-db", `${TOTAL} rows`, reply(DB, `${TOTAL} rows`, "event"));
  }
  for (let i = 0; i < events.length; i += REPLAY_BATCH) {
    const batch = events.slice(i, i + REPLAY_BATCH);
    const last = batch[batch.length - 1]!.position;
    const span = batch.length === 1 ? `event ${last}` : `events ${batch[0]!.position} to ${last}`;
    if (w.variant === "sourced") await ctx.hop("e-db-proj", span, { ms: 320, tone: "event", carry: span });
    await ctx.hop("c-proj-read", `${plural(batch.length, "sold seat")} into the new table`, { ms: DB, tone: "event", carry: plural(batch.length, "seat") });
    for (const event of batch) w.next.markSold(event.seat);
    w.next.position = last;
    w.replayed.push({ t: w.now, position: last });
  }
  await ctx.hop("c-proj-read", "queries read the new table from here on", { ms: EVENT, tone: "event", carry: "switch" });
  w.read = w.next;
  w.read.position = w.head;
  w.next = null;
  w.switched = w.now;
  w.table += 1;
}

const finish = async (run: Run): Promise<void> => void (await Promise.all(run.tasks));

export const runtime: BlueprintRuntime = {
  scenarios: {
    async buy(ctx) {
      const run = await start(ctx);
      await sell(run);
      await finish(run);
    },
    async map(ctx) {
      const run = await start(ctx);
      run.w.screen = null;
      await openMap(run);
    },
    async "buy-map"(ctx) {
      const run = await start(ctx);
      await sell(run);
      await openMap(run);
      await finish(run);
    },
    async stale(ctx) {
      const run = await start(ctx);
      await sell(run);
      await openMap(run);
      await sell(run);
      await finish(run);
    },
    async wait(ctx) {
      const run = await start(ctx);
      await sell(run);
      await openMap(run, run.w.head);
      await finish(run);
    },
    async rebuild(ctx) {
      const run = await start(ctx);
      await (run.w.variant === "same-tx" ? rebuildInPlace(run) : rebuildBeside(run));
      paint(run);
    },
  },
  marks: (variant) => worlds.get(variant as VariantId)?.marks() ?? {},
  view: (variant) => view(worlds.get(variant as VariantId)!),
};
