import type { BlueprintRuntime, Tone } from "../kit/types";
import { SEAT, SNAPSHOT_EVERY, SeatTaken, UPCOMING, isOld, toRaw, upcast, type Seat, type SeatEvent } from "./model";
import { SeatMap, WrongVersion, seatFromRow, type Fold, type Stored } from "./store";
import { CALL, DB, NET, paint, reply, start, world, type Run } from "./start";
import { view } from "./view";
import { WORDS, fmt, fromRows, hasProjection, plural, type Projection, type Request, type VariantId, type World } from "./world";

const POLL_MS = 700;
const FOLD_MS = 45;
const FOLD_EVENTS = 28;
const LAST_ONES = 5;
const LAST_MS = 90;
const BATCHES = 7;

interface Loaded {
  readonly seat: Seat;
  readonly version: number;
  readonly fold: Fold | null;
}

class Conflict extends Error {}

function request(w: World, who: string): Request {
  const r: Request = { key: String(w.requests.length), who, read: "", version: null, append: "", tone: "" };
  w.requests.push(r);
  return r;
}

async function runFold({ ctx, w }: Run, fold: Fold, r: Request, show: boolean): Promise<void> {
  if (show) {
    w.shown = fold;
    ctx.mark("seat", "replaying B7");
  }
  while (fold.left > 0) {
    const fast = fold.left > LAST_ONES;
    fold.step(fast ? Math.min(FOLD_EVENTS, fold.left - LAST_ONES) : 1);
    r.version = fold.at;
    await ctx.wait(fast ? FOLD_MS : LAST_MS);
  }
  if (show) ctx.mark("seat", `B7 at version ${fold.at}`);
}

async function load(run: Run, r: Request, date: string, tone: Tone, show = true): Promise<Loaded> {
  const { ctx, w } = run;
  const who = r.who === "clerk" || r.who === "support" ? "" : `${r.who}: `;
  await ctx.hop("c-api-repo", `${who}load B7`, { ms: CALL, tone, carry: "load B7" });
  if (w.rows) {
    await ctx.hop("c-repo-state", `${who}read the row of B7 for ${date}`, { ms: DB, tone, carry: `B7 ${date}` });
    const row = w.rows.get(SEAT, date);
    w.rowRead = true;
    await ctx.hop("c-repo-state", `${who}${row.status}, version ${row.version}`, reply(DB, `${row.status}, v${row.version}`, tone));
    r.read = "1 row";
    r.version = row.version;
    await ctx.hop("c-api-repo", `${who}B7 at version ${row.version}`, reply(CALL, undefined, tone));
    return { seat: seatFromRow(SEAT, date, row), version: row.version, fold: null };
  }
  if (w.variant === "snapshots") {
    await ctx.hop("c-repo-snap", "the latest snapshot of B7", { ms: DB, tone, carry: "snapshot B7" });
    const found = w.snap ? `at version ${w.snap.version}` : "none";
    await ctx.hop("c-repo-snap", w.snap ? `state ${found}` : "no snapshot", reply(DB, found, tone));
  }
  const from = w.snap?.version ?? 0;
  await ctx.hop("c-repo-log", `${who}read stream B7${from ? ` after version ${from}` : ""}`, { ms: DB, tone, carry: from ? `B7 after ${from}` : "stream B7" });
  const fold = w.fold(r.who);
  await ctx.hop("c-repo-log", `${who}${plural(fold.read, "event")}`, reply(DB, plural(fold.read, "event"), tone));
  r.read = fmt(fold.read);
  await runFold(run, fold, r, show);
  await ctx.hop("c-api-repo", `${who}B7 at version ${fold.at}`, reply(CALL, undefined, tone));
  return { seat: fold.seat, version: fold.at, fold };
}

function conflict(r: Request): void {
  r.append = "refused";
  r.tone = "fail";
}

async function append(run: Run, r: Request, loaded: Loaded, event: SeatEvent): Promise<void> {
  const { ctx, w } = run;
  const name = WORDS[event.type];
  await ctx.hop("c-api-repo", `append the ${name}, expected version ${loaded.version}`, { ms: CALL, tone: "write" });
  const slot = r.who === "clerk 2" ? 1 : 0;
  w.attempts[slot] = { who: r.who, version: loaded.version + 1, event, refused: false };
  await ctx.hop("c-repo-log", `append if B7 is at version ${loaded.version}`, { ms: DB, tone: "write", carry: `${name}, expects ${loaded.version}` });
  let stored: Stored;
  try {
    stored = w.log.append(SEAT, loaded.version, toRaw(event));
  } catch (error) {
    if (!(error instanceof WrongVersion)) throw error;
    w.attempts[slot] = { who: r.who, version: loaded.version + 1, event, refused: true };
    conflict(r);
    ctx.mark("db", `B7 is at version ${error.actual}`, "fail");
    await ctx.hop("c-repo-log", `refused, B7 is at version ${error.actual}`, reply(DB, `refused, at ${error.actual}`, "fail"));
    await ctx.hop("c-api-repo", "version conflict", reply(CALL, "conflict", "fail"));
    throw new Conflict();
  }
  w.attempts[slot] = null;
  r.append = "stored";
  r.tone = "write";
  w.changed = event.date;
  loaded.fold?.extend(stored);
  committed(run);
  await ctx.hop("c-repo-log", `stored as version ${stored.version}, position ${stored.position}`, reply(DB, `version ${stored.version}`, "write"));
  if (w.snap && loaded.fold && stored.version - w.snap.version >= SNAPSHOT_EVERY) {
    w.snap = { version: stored.version, state: loaded.seat.state() };
    await ctx.hop("c-repo-snap", `snapshot at version ${stored.version}`, { ms: DB, tone: "write", carry: `at version ${stored.version}` });
  }
  await ctx.hop("c-api-repo", "stored", reply(CALL, undefined, "write"));
}

async function saveRow(run: Run, r: Request, loaded: Loaded, event: SeatEvent): Promise<void> {
  const { ctx, w } = run;
  const rows = w.rows!;
  const name = WORDS[event.type];
  await ctx.hop("c-api-repo", `save the ${name}, expected version ${loaded.version}`, { ms: CALL, tone: "write" });
  await ctx.hop("c-repo-state", `update B7 if the row is still at version ${loaded.version}`, { ms: DB, tone: "write", carry: `${name}, expects v${loaded.version}` });
  try {
    if (event.type === "SeatSold") rows.update(SEAT, event.date, "sold", event.order, loaded.version);
    else rows.update(SEAT, event.date, "free", null, loaded.version);
  } catch (error) {
    if (!(error instanceof WrongVersion)) throw error;
    conflict(r);
    ctx.mark("state", `row is at version ${error.actual}`, "fail");
    await ctx.hop("c-repo-state", `not updated, the row is at version ${error.actual}`, reply(DB, `refused, at v${error.actual}`, "fail"));
    await ctx.hop("c-api-repo", "version conflict", reply(CALL, "conflict", "fail"));
    throw new Conflict();
  }
  w.changed = event.date;
  await ctx.hop("c-repo-log", w.variant === "audit" ? `insert the history row: ${name}` : `insert the event: ${name}`, { ms: DB, tone: "write", carry: `${name} ${event.date}` });
  w.log.append(SEAT, null, toRaw(event));
  r.append = "stored";
  r.tone = "write";
  committed(run);
  await ctx.hop("c-repo-state", "both committed", reply(DB, "committed", "write"));
  await ctx.hop("c-api-repo", "saved", reply(CALL, undefined, "write"));
}

function committed(run: Run): void {
  paint(run);
  if (!hasProjection(run.w.variant)) return;
  run.tasks.push(project(run, run.w.mapped, POLL_MS), project(run, run.w.refunded, POLL_MS + 700));
}

const save = (run: Run, r: Request, loaded: Loaded, event: SeatEvent): Promise<void> => (fromRows(run.w.variant) ? saveRow : append)(run, r, loaded, event);

async function sell(run: Run, date: string, who = "clerk"): Promise<void> {
  const { ctx, w } = run;
  const said = who === "clerk" ? "" : `${who}: `;
  w.date = date;
  await ctx.hop("c-client-api", `${said}sell B7 for ${date}`, { ms: NET, tone: "write", carry: `${said}sell B7` });
  for (;;) {
    const r = request(w, who);
    const again = w.requests.filter((x) => x.who === who).length > 1;
    const loaded = await load(run, r, date, "write", again || w.shown === null);
    await ctx.hop("c-api-seat", `${said}sell B7 for ${date}`, { ms: CALL, tone: "write", carry: `sell ${date}` });
    const order = w.nextOrder;
    let event: SeatEvent;
    try {
      event = loaded.seat.sell(date, order, w.nextCustomer);
    } catch (error) {
      if (!(error instanceof SeatTaken)) throw error;
      r.append = "sold already";
      r.tone = "fail";
      ctx.mark("seat", w.rows ? "" : `${date} is sold`, "fail");
      await ctx.hop("c-api-seat", `${said}refused, B7 is sold for ${date}`, reply(CALL, "sold already", "fail"));
      await ctx.hop("c-client-api", `${said}409, B7 is sold for ${date}`, reply(NET, `${said}409`, "fail"));
      return;
    }
    w.nextOrder += 1;
    w.nextCustomer += 1;
    await ctx.hop("c-api-seat", `${said}sale, order ${order}`, reply(CALL, "sale", "write"));
    try {
      await save(run, r, loaded, event);
    } catch (error) {
      if (!(error instanceof Conflict)) throw error;
      continue;
    }
    await ctx.hop("c-client-api", `${said}201, order ${order}`, reply(NET, `${said}201`, "ok"));
    return;
  }
}

const describe = (batch: readonly Stored[]): string => (batch.length === 1 ? `${WORDS[batch[0]!.raw.type]} ${batch[0]!.stream}` : plural(batch.length, "event"));

async function project(run: Run, p: Projection, after: number): Promise<void> {
  const { ctx, w } = run;
  await ctx.wait(after);
  const batch = w.log.range(p.at, w.log.position);
  if (batch.length === 0) return;
  await ctx.hop("e-log-proj", `${p.name}: ${describe(batch)}`, { ms: 360, tone: "event", carry: describe(batch) });
  const mine = p === w.mapped ? batch : batch.filter((s) => s.raw.type === "SeatRefunded");
  if (mine.length > 0) await ctx.hop("c-proj-read", `${p.name}: ${describe(mine)}`, { ms: 260, tone: "event", carry: p === w.mapped ? "seat map" : "refunds" });
  for (const s of mine) (p === w.mapped ? w.map : w.refunds).apply(s.stream, upcast(s.raw));
  p.at = batch[batch.length - 1]!.position;
  paint(run);
}

async function byHand(run: Run): Promise<void> {
  const { ctx, w } = run;
  const date = w.soldNight();
  w.date = date;
  await ctx.hop("c-support-state", `set B7 free for ${date} in the database console`, { ms: NET, tone: "write", carry: `B7 ${date} free` });
  w.rows!.update(SEAT, date, "free", null, null);
  w.changed = date;
  w.byHand = date;
  paint(run);
  await ctx.hop("c-support-state", "1 row updated", reply(NET, "1 row", "write"));
}

async function refund(run: Run): Promise<void> {
  const { ctx, w } = run;
  const date = w.soldNight();
  w.date = date;
  paint(run);
  await ctx.hop("c-support-api", `refund B7 for ${date}`, { ms: NET, tone: "write", carry: `refund ${date}` });
  const r = request(w, "support");
  const loaded = await load(run, r, date, "write");
  await ctx.hop("c-api-seat", `refund B7 for ${date}`, { ms: CALL, tone: "write", carry: `refund ${date}` });
  const event = loaded.seat.refund(date, "support");
  await ctx.hop("c-api-seat", "refund", reply(CALL, "refund", "write"));
  await save(run, r, loaded, event);
  await ctx.hop("c-support-api", `refunded, B7 is free for ${date}`, reply(NET, "refunded", "ok"));
}

async function readHistory({ ctx, w }: Run): Promise<void> {
  const tone = "read";
  await ctx.hop("c-client-api", "sales history of B7", { ms: NET, tone, carry: "sales of B7" });
  await ctx.hop("c-api-repo", "sales history of B7", { ms: CALL, tone });
  await ctx.hop("c-repo-log", "read B7 from the first event", { ms: DB, tone, carry: "B7 from 1" });
  const stored = w.log.read(SEAT);
  await ctx.hop("c-repo-log", plural(stored.length, w.variant === "audit" ? "row" : "event"), reply(DB, plural(stored.length, w.variant === "audit" ? "row" : "event"), tone));
  const scan = { at: 0, sales: 0, converted: 0, shown: null as { raw: Stored["raw"]; event: SeatEvent } | null };
  w.scan = scan;
  while (scan.at < stored.length) {
    const slow = scan.converted < 3 && w.variant !== "audit";
    for (const s of stored.slice(scan.at, slow ? undefined : scan.at + 14)) {
      scan.at += 1;
      if (s.raw.type !== "SeatSold") continue;
      scan.sales += 1;
      if (!isOld(s.raw) && scan.converted > 0) continue;
      scan.shown = { raw: s.raw, event: upcast(s.raw) };
      if (isOld(s.raw)) scan.converted += 1;
      if (slow) break;
    }
    await ctx.wait(slow ? 420 : 45);
  }
  await ctx.hop("c-api-repo", `${plural(scan.sales, "sale")} in the current shape`, reply(CALL, plural(scan.sales, "sale"), tone));
  await ctx.hop("c-client-api", `200, ${plural(scan.sales, "sale")}`, reply(NET, plural(scan.sales, "sale"), "ok"));
}

async function replayMap(run: Run): Promise<void> {
  const { ctx, w } = run;
  const end = w.log.position;
  const next = { map: new SeatMap(), at: 0 };
  w.next = next;
  const size = Math.ceil(end / BATCHES);
  while (next.at < end) {
    const to = Math.min(end, next.at + size);
    await ctx.hop("e-log-proj", `events ${fmt(next.at + 1)} to ${fmt(to)}`, { ms: 220, tone: "event", carry: `up to ${fmt(to)}` });
    for (const s of w.log.range(next.at, to)) next.map.apply(s.stream, upcast(s.raw));
    next.at = to;
    await ctx.hop("c-proj-read", "into a new table", { ms: 200, tone: "event" });
  }
  await ctx.hop("c-proj-read", "reads use the new table from here on", { ms: NET, tone: "event", carry: "switch" });
  w.map = next.map;
  w.mapped.at = next.at;
  w.next = null;
  paint(run);
}

const finish = async (run: Run): Promise<void> => void (await Promise.all(run.tasks));

export const runtime: BlueprintRuntime = {
  scenarios: {
    async buy(ctx) {
      const run = await start(ctx);
      await sell(run, UPCOMING[0]!);
      await finish(run);
    },
    async race(ctx) {
      const run = await start(ctx);
      const second = async (): Promise<void> => {
        await run.ctx.wait(240);
        await sell(run, UPCOMING[0]!, "clerk 2");
      };
      await Promise.all([sell(run, UPCOMING[0]!, "clerk 1"), second()]);
      await finish(run);
    },
    async load(ctx) {
      const run = await start(ctx);
      await load(run, request(run.w, "clerk"), run.w.date, "read");
    },
    async "load-all"(ctx) {
      const run = await start(ctx);
      run.w.snap = null;
      paint(run);
      ctx.mark("snap", "deleted", "write");
      await load(run, request(run.w, "clerk"), run.w.date, "read");
    },
    async fix(ctx) {
      const run = await start(ctx);
      if (!run.w.rows) {
        await refund(run);
        await finish(run);
        return;
      }
      await byHand(run);
      if (run.w.variant === "audit") ctx.mark("db", "no row for the change", "fail");
      else ctx.mark("readdb", `B7 ${run.w.date} still sold`, "fail");
    },
    async rebuild(ctx) {
      const run = await start(ctx);
      if (run.w.rows) await byHand(run);
      await replayMap(run);
      if (run.w.drifted()) ctx.mark("readdb", `B7 ${run.w.date} still sold`, "fail");
    },
    async old(ctx) {
      const run = await start(ctx);
      await readHistory(run);
    },
  },
  marks: (variant) => world(variant as VariantId).marks(),
  view: (variant) => view(world(variant as VariantId)),
};
