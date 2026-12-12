import type { BlueprintRuntime, RunContext, Tone } from "../kit/types";
import {
  EventStore,
  NotSold,
  PAST,
  RowConflict,
  SEAT,
  SEATS,
  SEED,
  SNAPSHOT_EVERY,
  Seat,
  SeatMap,
  SeatTable,
  SeatTaken,
  TONIGHT,
  UPCOMING,
  WrongVersion,
  isOld,
  migrate,
  seatFromRow,
  toRaw,
  upcast,
  type SeatEvent,
  type Snapshot,
  type Stored,
} from "./model";

type Variant = "audit" | "alongside" | "sourced" | "snapshots";

const FAST = 200;
const DB = 300;
const NET = 420;
const POLL_MS = 600;
const BATCH = 4000;

const fromRows = (v: Variant): boolean => v === "audit" || v === "alongside";
const hasProjection = (v: Variant): boolean => v !== "audit";
const fmt = (n: number): string => n.toLocaleString("en-GB");
const WORDS: Record<Stored["raw"]["type"], string> = { SeatHeld: "hold", HoldExpired: "hold expired", SeatSold: "sale", SeatRefunded: "refund" };
const plural = (n: number, word: string): string => `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;

interface World {
  v: Variant;
  rows: SeatTable;
  log: EventStore;
  snaps: Map<string, Snapshot>;
  read: SeatMap;
  checkpoint: number;
  nextOrder: number;
  nextCustomer: number;
  date: string;
}

function seed(v: Variant): World {
  const w: World = {
    v,
    rows: new SeatTable(),
    log: new EventStore(),
    snaps: new Map(),
    read: new SeatMap(),
    checkpoint: 0,
    nextOrder: SEED.lastOrder + 1,
    nextCustomer: SEED.lastCustomer + 1,
    date: TONIGHT,
  };
  const seats = new Map<string, Seat>(SEATS.map((s) => [s, new Seat(s)]));
  for (const e of SEED.events) {
    const [stored] = w.log.append(e.stream, null, [v === "audit" ? migrate(e.raw) : e.raw]);
    const event = upcast(e.raw);
    if (fromRows(v)) w.rows.applyEvent(e.stream, event);
    if (hasProjection(v)) w.read.apply(e.stream, event);
    if (v === "snapshots") {
      const seat = seats.get(e.stream)!;
      seat.apply(event);
      if (stored!.version % SNAPSHOT_EVERY === 0) w.snaps.set(e.stream, { version: stored!.version, state: seat.state() });
    }
  }
  w.checkpoint = w.log.position;
  return w;
}

const worlds = new Map<Variant, World>();
function world(v: Variant): World {
  let w = worlds.get(v);
  if (!w) {
    w = seed(v);
    worlds.set(v, w);
  }
  return w;
}

function reset(): void {
  worlds.clear();
}

interface Replayed {
  seat: Seat;
  version: number;
  replayed: number;
  old: number;
  from: number;
}

function replay(w: World): Replayed {
  const snap = w.v === "snapshots" ? w.snaps.get(SEAT) : undefined;
  const seat = snap ? Seat.from(SEAT, snap.state) : new Seat(SEAT);
  const from = snap?.version ?? 0;
  const events = w.log.read(SEAT, from);
  let old = 0;
  for (const s of events) {
    if (isOld(s.raw)) old += 1;
    seat.apply(upcast(s.raw));
  }
  return { seat, version: from + events.length, replayed: events.length, old, from };
}

function soldNow(w: World, date: string): boolean {
  if (fromRows(w.v)) return w.rows.get(SEAT, date).status === "sold";
  return replay(w).seat.soldFor(date) !== undefined;
}

function freeDate(w: World): string | undefined {
  return UPCOMING.find((d) => !soldNow(w, d) && (!fromRows(w.v) || w.rows.get(SEAT, d).status === "free"));
}

function soldDate(w: World): string | undefined {
  return UPCOMING.find((d) => soldNow(w, d));
}

const stateMark = (w: World, date: string): string => `B7 ${date}: ${w.rows.get(SEAT, date).status}`;
const readMark = (w: World, date: string): string => `B7 ${date}: ${w.read.isSold(SEAT, date) ? "sold" : "free"}`;
const snapMark = (w: World): string => {
  const s = w.snaps.get(SEAT);
  return s ? `B7 at version ${s.version}` : "none for B7";
};
function logMark(w: World): string {
  if (w.v === "audit") return plural(w.log.position, "row");
  if (w.v === "alongside") return plural(w.log.position, "event");
  return `B7 at version ${w.log.version(SEAT)}`;
}
function lagMark(w: World): string {
  const n = w.log.position - w.checkpoint;
  return n === 0 ? "caught up" : `${plural(n, "event")} behind`;
}

interface Loaded {
  seat: Seat;
  version: number;
}

async function load(ctx: RunContext, w: World, date: string, p: string, tone?: Tone): Promise<Loaded> {
  if (fromRows(w.v)) {
    await ctx.hop("c-api-repo", `${p}load B7 for ${date}`, { ms: FAST, tone });
    await ctx.hop("c-repo-state", `read the row for B7, ${date}`, { ms: DB, tone });
    const row = w.rows.get(SEAT, date);
    await ctx.hop("c-repo-state", `${row.status}, version ${row.version}`, { back: true, ms: DB, tone });
    await ctx.hop("c-api-repo", `${p}B7, version ${row.version}`, { back: true, ms: FAST, tone });
    ctx.mark("repo", "1 row read", tone ?? "read");
    return { seat: seatFromRow(SEAT, date, row), version: row.version };
  }
  await ctx.hop("c-api-repo", `${p}load B7`, { ms: FAST, tone });
  if (w.v === "snapshots") {
    await ctx.hop("c-repo-snap", "latest snapshot of B7", { ms: DB, tone });
    const snap = w.snaps.get(SEAT);
    await ctx.hop("c-repo-snap", snap ? `state at version ${snap.version}` : "no snapshot", { back: true, ms: DB, tone });
    await ctx.hop("c-repo-log", `read B7 after version ${snap?.version ?? 0}`, { ms: DB, tone });
  } else {
    await ctx.hop("c-repo-log", "read stream B7", { ms: DB, tone });
  }
  const r = replay(w);
  await ctx.hop("c-repo-log", plural(r.replayed, "event"), { back: true, ms: DB, tone });
  const how = r.from ? `snapshot and ${plural(r.replayed, "event")}` : `replayed ${plural(r.replayed, "event")}`;
  ctx.mark("repo", how, tone ?? "read");
  await ctx.hop("c-api-repo", `${p}${how}, version ${r.version}`, { back: true, ms: FAST, tone });
  return { seat: r.seat, version: r.version };
}

class Conflict extends Error {}

async function save(ctx: RunContext, w: World, loaded: Loaded, event: SeatEvent, p: string): Promise<void> {
  const name = event.type === "SeatSold" ? "sale" : "refund";
  await ctx.hop("c-api-repo", `${p}append the ${name}, expects version ${loaded.version}`, { ms: FAST });
  await ctx.hop("c-repo-log", `append if B7 is at version ${loaded.version}`, { ms: DB });
  try {
    w.log.append(SEAT, loaded.version, [toRaw(event)]);
  } catch (err) {
    if (!(err instanceof WrongVersion)) throw err;
    await ctx.hop("c-repo-log", `refused, B7 is at version ${err.actual}`, { back: true, ms: DB, tone: "fail" });
    await ctx.hop("c-api-repo", `${p}version conflict`, { back: true, ms: FAST, tone: "fail" });
    throw new Conflict();
  }
  const version = loaded.version + 1;
  ctx.mark("db", logMark(w), "write");
  if (hasProjection(w.v)) ctx.mark("projector", lagMark(w), "event");
  await ctx.hop("c-repo-log", `${name} stored, version ${version}`, { back: true, ms: DB });
  if (w.v === "snapshots") {
    const last = w.snaps.get(SEAT)?.version ?? 0;
    if (version - last >= SNAPSHOT_EVERY) {
      loaded.seat.apply(event);
      w.snaps.set(SEAT, { version, state: loaded.seat.state() });
      await ctx.hop("c-repo-snap", `snapshot at version ${version}`, { ms: DB });
      ctx.mark("snap", snapMark(w), "write");
    }
  }
  await ctx.hop("c-api-repo", `${p}saved`, { back: true, ms: FAST });
}

async function saveRow(ctx: RunContext, w: World, loaded: Loaded, event: SeatEvent, p: string): Promise<void> {
  await ctx.hop("c-api-repo", `${p}save, expects version ${loaded.version}`, { ms: FAST });
  await ctx.hop("c-repo-state", `update B7 if still version ${loaded.version}`, { ms: DB });
  const next = event.type === "SeatSold" ? { status: "sold" as const, order: event.order } : { status: "free" as const, order: null };
  try {
    w.rows.update(SEAT, event.date, next, loaded.version);
  } catch (err) {
    if (!(err instanceof RowConflict)) throw err;
    await ctx.hop("c-repo-state", `not updated, B7 is at version ${err.actual}`, { back: true, ms: DB, tone: "fail" });
    await ctx.hop("c-api-repo", `${p}version conflict`, { back: true, ms: FAST, tone: "fail" });
    throw new Conflict();
  }
  w.log.append(SEAT, null, [toRaw(event)]);
  ctx.mark("state", stateMark(w, event.date), "write");
  ctx.mark("db", logMark(w), "write");
  if (hasProjection(w.v)) ctx.mark("projector", lagMark(w), "event");
  const what = event.type === "SeatSold" ? `sold to order ${event.order}` : "refunded";
  await ctx.hop("c-repo-log", w.v === "audit" ? `history row: ${what}` : `event: ${what}`, { ms: DB });
  await ctx.hop("c-repo-state", "committed", { back: true, ms: DB });
  await ctx.hop("c-api-repo", `${p}saved`, { back: true, ms: FAST });
}

const store = (ctx: RunContext, w: World, loaded: Loaded, event: SeatEvent, p: string): Promise<void> =>
  fromRows(w.v) ? saveRow(ctx, w, loaded, event, p) : save(ctx, w, loaded, event, p);

async function purchase(ctx: RunContext, w: World, date: string, p: string): Promise<boolean> {
  await ctx.hop("c-client-api", `${p}sell B7 for ${date}`, { ms: NET });
  for (;;) {
    const loaded = await load(ctx, w, date, p);
    await ctx.hop("c-api-seat", `${p}sell B7 for ${date}`, { ms: FAST });
    let event: SeatEvent;
    try {
      event = loaded.seat.sell(date, w.nextOrder, w.nextCustomer);
    } catch (err) {
      if (!(err instanceof SeatTaken)) throw err;
      await ctx.hop("c-api-seat", `${p}refused, already sold`, { back: true, ms: FAST, tone: "fail" });
      await ctx.hop("c-client-api", `${p}409, B7 sold for ${date}`, { back: true, ms: NET, tone: "fail" });
      ctx.mark("client", `B7 ${date} already sold`, "fail");
      return false;
    }
    w.nextOrder += 1;
    w.nextCustomer += 1;
    const order = event.type === "SeatSold" ? event.order : 0;
    await ctx.hop("c-api-seat", `${p}sold, order ${order}`, { back: true, ms: FAST });
    try {
      await store(ctx, w, loaded, event, p);
    } catch (err) {
      if (!(err instanceof Conflict)) throw err;
      ctx.note(`${p}reload and try again`, "fail");
      continue;
    }
    w.date = date;
    await ctx.hop("c-client-api", `${p}201, order ${order}`, { back: true, ms: NET, tone: "ok" });
    ctx.mark("client", `order ${order}, B7 ${date}`, "ok");
    return true;
  }
}

function describe(batch: readonly Stored[]): string {
  if (batch.length !== 1) return plural(batch.length, "event");
  const s = batch[0]!;
  return `${WORDS[s.raw.type]}, ${s.stream} ${s.raw.date}`;
}

async function project(ctx: RunContext, w: World): Promise<void> {
  if (!hasProjection(w.v) || w.checkpoint === w.log.position) return;
  await ctx.wait(POLL_MS);
  while (w.checkpoint < w.log.position) {
    const batch = w.log.readAll(w.checkpoint);
    await ctx.hop("e-log-proj", describe(batch), { tone: "event", ms: 380 });
    for (const s of batch) w.read.apply(s.stream, upcast(s.raw));
    const last = batch[batch.length - 1]!;
    await ctx.hop("c-proj-read", `B7 ${last.raw.date}: ${w.read.isSold(SEAT, last.raw.date) ? "sold" : "free"}`, { tone: "event", ms: 320 });
    w.checkpoint = last.position;
    ctx.mark("readdb", readMark(w, last.raw.date), "event");
    ctx.mark("projector", lagMark(w), "ok");
  }
}

function freshDate(ctx: RunContext, v: Variant): { w: World; date: string } {
  let w = world(v);
  let date = freeDate(w);
  if (!date) {
    worlds.set(v, seed(v));
    w = world(v);
    date = freeDate(w)!;
    ctx.note("every coming date was sold, so the data was reset", "read");
  }
  return { w, date };
}

async function buy(ctx: RunContext): Promise<void> {
  const { w, date } = freshDate(ctx, ctx.variant as Variant);
  if (await purchase(ctx, w, date, "")) await project(ctx, w);
}

async function race(ctx: RunContext): Promise<void> {
  const { w, date } = freshDate(ctx, ctx.variant as Variant);
  const second = async (): Promise<boolean> => {
    await ctx.wait(260);
    return purchase(ctx, w, date, "clerk 2: ");
  };
  await Promise.all([purchase(ctx, w, date, "clerk 1: "), second()]);
  await project(ctx, w);
}

async function loadSeat(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const w = world(v);
  await load(ctx, w, TONIGHT, "", "read");
  if (fromRows(v)) {
    ctx.note(`the row holds B7's state for ${TONIGHT}, nothing to replay`, "read");
    return;
  }
  const r = replay(w);
  if (r.from) ctx.note(`skipped ${plural(r.from, "event")} covered by the snapshot`, "read");
  ctx.note(`replayed ${plural(r.replayed, "event")}, ${fmt(r.old)} of them upcast`, "read");
}

async function fix(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const w = world(v);
  const date = soldDate(w);
  if (!date) {
    ctx.note("B7 is not sold for any coming date", "read");
    return;
  }
  if (fromRows(v)) {
    await ctx.hop("c-support-state", `set B7 free for ${date}`, { ms: NET });
    w.rows.update(SEAT, date, { status: "free", order: null }, null);
    w.date = date;
    ctx.mark("state", stateMark(w, date), "write");
    await ctx.hop("c-support-state", "1 row updated", { back: true, ms: NET });
    if (v === "audit") {
      const last = w.log.read(SEAT).filter((s) => s.raw.date === date).pop();
      const ends = last?.raw.type === "SeatSold" ? "the sale" : "an older change";
      ctx.note(`history for B7 ${date} still ends at ${ends}`, "fail");
      ctx.mark("db", "no row for the fix", "fail");
    } else {
      ctx.note("no event, so the seat map still has B7 sold", "fail");
      ctx.mark("readdb", readMark(w, date), "fail");
    }
    return;
  }
  await ctx.hop("c-support-api", `refund B7 for ${date}`, { ms: NET });
  for (;;) {
    const loaded = await load(ctx, w, date, "");
    await ctx.hop("c-api-seat", `refund B7 for ${date}`, { ms: FAST });
    let event: SeatEvent;
    try {
      event = loaded.seat.refund(date, "support");
    } catch (err) {
      if (!(err instanceof NotSold)) throw err;
      await ctx.hop("c-api-seat", "refused, not sold", { back: true, ms: FAST, tone: "fail" });
      await ctx.hop("c-support-api", `409, B7 free for ${date}`, { back: true, ms: NET, tone: "fail" });
      return;
    }
    await ctx.hop("c-api-seat", "refunded", { back: true, ms: FAST });
    try {
      await store(ctx, w, loaded, event, "");
    } catch (err) {
      if (!(err instanceof Conflict)) throw err;
      continue;
    }
    break;
  }
  w.date = date;
  await ctx.hop("c-support-api", `refunded, B7 free for ${date}`, { back: true, ms: NET, tone: "ok" });
  await project(ctx, w);
}

function differences(w: World, next: SeatMap): { seat: string; date: string }[] {
  const out: { seat: string; date: string }[] = [];
  for (const seat of SEATS) {
    for (const date of [...PAST, ...UPCOMING]) {
      if ((w.rows.get(seat, date).status === "sold") !== next.isSold(seat, date)) out.push({ seat, date });
    }
  }
  return out;
}

async function rebuild(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const w = world(v);
  if (!hasProjection(v)) {
    ctx.note("no read model: the seat map is a query on the seats table", "read");
    ctx.mark("state", stateMark(w, TONIGHT), "read");
    return;
  }
  if (v === "snapshots") ctx.note("projections read events, never snapshots", "event");
  const upTo = w.log.position;
  const next = new SeatMap();
  let old = 0;
  ctx.mark("projector", `replayed 0 of ${fmt(upTo)}`, "event");
  for (let i = 0; i < upTo; i += BATCH) {
    const batch = w.log.all.slice(i, Math.min(i + BATCH, upTo));
    await ctx.hop("e-log-proj", `events ${fmt(i + 1)} to ${fmt(i + batch.length)}`, { ms: 360 });
    for (const s of batch) {
      if (isOld(s.raw)) old += 1;
      next.apply(s.stream, upcast(s.raw));
    }
    await ctx.hop("c-proj-read", `into a new seat map table`, { ms: 300 });
    ctx.mark("projector", `replayed ${fmt(i + batch.length)} of ${fmt(upTo)}`, "event");
  }
  ctx.note(`${fmt(old)} old sales upcast on the way`, "read");
  await ctx.hop("c-proj-read", "switch reads to the new table", { ms: 320 });
  w.read = next;
  w.checkpoint = upTo;
  ctx.mark("readdb", readMark(w, w.date), "ok");
  ctx.mark("projector", lagMark(w), "ok");
  if (v === "alongside") {
    const diff = differences(w, next);
    const first = diff[0];
    if (first) {
      const sold = next.isSold(first.seat, first.date);
      ctx.note(`rebuilt map: ${first.seat} ${first.date} ${sold ? "sold" : "free"}, seats table: ${sold ? "free" : "sold"}`, "fail");
      ctx.mark("readdb", readMark(w, first.date), "fail");
    } else {
      ctx.note("rebuilt map agrees with the seats table", "ok");
    }
  }
  await project(ctx, w);
}

async function oldSale(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const w = world(v);
  await ctx.hop("c-client-api", "sales history of B7", { ms: NET, tone: "read" });
  await ctx.hop("c-api-repo", "history of B7", { ms: FAST, tone: "read" });
  const stored = w.log.read(SEAT);
  const sales = stored.filter((s) => s.raw.type === "SeatSold");
  const first = sales[0]!;
  if (v === "audit") {
    await ctx.hop("c-repo-log", "history rows for B7", { ms: DB, tone: "read" });
    await ctx.hop("c-repo-log", plural(stored.length, "row"), { back: true, ms: DB, tone: "read" });
    const e = upcast(first.raw);
    const price = e.type === "SeatSold" ? `${e.price.amount} ${e.price.currency}` : "";
    ctx.note(`rows were migrated in place, the ${first.raw.date} sale reads ${price}`, "read");
  } else {
    if (v === "snapshots") ctx.note("a full history starts at the first event, not at the snapshot", "read");
    await ctx.hop("c-repo-log", "read B7 from the first event", { ms: DB, tone: "read" });
    const old = stored.filter((s) => isOld(s.raw)).length;
    await ctx.hop("c-repo-log", `${plural(stored.length, "event")}, ${fmt(old)} in the old shape`, { back: true, ms: DB, tone: "read" });
    const raw = first.raw;
    if (raw.type === "SeatSold" && raw.schema === 1) {
      ctx.note(`${raw.date} sale, schema 1: price ${raw.price}`, "read");
      const e = upcast(raw);
      if (e.type === "SeatSold") ctx.note(`upcast to schema 2: price ${e.price.amount} ${e.price.currency}`, "ok");
    }
  }
  ctx.mark("repo", `${plural(sales.length, "sale")} read`, "read");
  await ctx.hop("c-api-repo", `${plural(sales.length, "sale")}, current shape`, { back: true, ms: FAST, tone: "read" });
  await ctx.hop("c-client-api", `200, sales since ${first.raw.date}`, { back: true, ms: NET, tone: "ok" });
}

export const runtime: BlueprintRuntime = {
  scenarios: { buy, race, load: loadSeat, fix, rebuild, old: oldSale },
  reset,
  marks: (variant) => {
    const v = variant as Variant;
    const w = world(v);
    const out: Record<string, string> = { db: logMark(w) };
    if (fromRows(v)) out.state = stateMark(w, w.date);
    if (hasProjection(v)) {
      out.readdb = readMark(w, w.date);
      out.projector = lagMark(w);
    }
    if (v === "snapshots") out.snap = snapMark(w);
    return out;
  },
};
