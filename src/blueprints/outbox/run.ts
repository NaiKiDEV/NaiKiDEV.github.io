import type { BlueprintRuntime, RunContext, Tone } from "../kit/types";
import { INSTANCES, POLL_MS, RESTART_MS, VARIANTS, World, doorFor, plural, usesInbox, usesOutbox, type Message, type VariantId } from "./model";

type Fault = "none" | "commit" | "crash";

interface Run {
  readonly ctx: RunContext;
  readonly w: World;
  readonly inflight: Set<Promise<void>>;
}

const worlds = new Map<VariantId, World>();

function reset(): void {
  for (const v of VARIANTS) worlds.set(v, new World(v));
}
reset();

const named = (m: Message): string => `${m.type} ${m.order}`;

function paint(ctx: RunContext, w: World, only?: string, tone?: Tone): void {
  for (const [piece, text] of Object.entries(w.marks())) {
    if (!only || only === piece) ctx.mark(piece, text, tone);
  }
}

function publish(run: Run, message: Message): void {
  run.w.queue.push(message);
  pump(run);
}

function pump(run: Run): void {
  if (run.ctx.signal.aborted) return;
  for (let i = 0; i < INSTANCES; i++) {
    if (run.w.busy[i] !== null) continue;
    const message = run.w.claim(i);
    if (!message) return;
    const done: Promise<void> = consume(run, i, message).finally(() => {
      run.inflight.delete(done);
      run.w.release(i);
      pump(run);
    });
    done.catch(() => undefined);
    run.inflight.add(done);
  }
}

async function settle(run: Run): Promise<void> {
  while (run.inflight.size > 0) await Promise.all([...run.inflight]);
}

async function consume(run: Run, instance: number, m: Message): Promise<void> {
  const { ctx, w } = run;
  const inbox = usesInbox(w.variant);
  const commit = inbox ? ", commit" : "";
  await ctx.hop("e-broker-consumer", `${named(m)} to instance ${instance + 1}`, { tone: "event", ms: 520 });
  if (inbox) {
    await ctx.hop("c-consumer-edb", `begin, insert message ${m.id} into the inbox`, { tone: "event", ms: 260 });
    if (w.entry.inbox.has(m.id)) {
      await ctx.hop("c-consumer-edb", `message ${m.id} is already there, roll back`, { back: true, tone: "ok", ms: 260 });
      await ctx.hop("e-broker-consumer", "skipped as a duplicate, acknowledged", { back: true, tone: "ok", ms: 240 });
      return;
    }
    await ctx.hop("c-consumer-edb", "inserted", { back: true, tone: "event", ms: 260 });
  }
  if (m.type === "TicketSold") {
    await ctx.hop("c-consumer-edb", `find the door for ${m.seat}`, { tone: "event", ms: 300 });
    await ctx.hop("c-consumer-edb", doorFor(m.seat), { back: true, tone: "event", ms: 300 });
    await ctx.hop("c-consumer-edb", `insert ticket ${m.seat} for order ${m.order}${commit}`, { tone: "event", ms: 260 });
    w.entry.insertTicket(m);
    if (inbox) w.entry.inbox.add(m.id);
    paint(ctx, w, "entry-db", "event");
    await ctx.hop("c-consumer-edb", "1 row", { back: true, tone: "event", ms: 260 });
  } else {
    await ctx.hop("c-consumer-edb", `void tickets of order ${m.order}${commit}`, { tone: "event", ms: 260 });
    const n = w.entry.voidTickets(m.order);
    if (inbox) w.entry.inbox.add(m.id);
    paint(ctx, w, "entry-db", "event");
    await ctx.hop("c-consumer-edb", plural(n, "row"), { back: true, tone: n === 0 ? "fail" : "event", ms: 260 });
  }
  await ctx.hop("e-broker-consumer", "acknowledged", { back: true, tone: "event", ms: 240 });
}

async function relay(run: Run, crash: boolean): Promise<boolean> {
  const { ctx, w } = run;
  await ctx.wait(POLL_MS);
  await ctx.hop("c-relay-db", "read unpublished outbox rows", { tone: "event", ms: 300 });
  const rows = w.sales.unpublished();
  await ctx.hop("c-relay-db", rows.length === 0 ? "none" : plural(rows.length, "row"), { back: true, tone: "event", ms: 300 });
  if (rows.length === 0) return false;
  for (const row of rows) {
    await ctx.hop("e-relay-broker", `publish ${named(row.message)}`, { tone: "event", ms: 420 });
    publish(run, row.message);
  }
  await ctx.hop("e-relay-broker", rows.length === 1 ? "confirmed" : `${rows.length} confirmed`, { back: true, tone: "event", ms: 300 });
  const ids = rows.map((r) => r.message.id).join(" and ");
  const noun = rows.length === 1 ? "message" : "messages";
  if (crash) {
    w.relayUp = false;
    ctx.mark("relay", w.relayMark(), "fail");
    ctx.note(`relay stops before marking ${noun} ${ids} published`, "fail");
    return true;
  }
  await ctx.hop("c-relay-db", `mark ${noun} ${ids} published`, { tone: "event", ms: 300 });
  for (const row of rows) row.published = true;
  ctx.mark("relay", w.relayMark(), "ok");
  return false;
}

async function rejectCommit(run: Run, order: number, rolledBack: string): Promise<number> {
  const { ctx } = run;
  await ctx.hop("c-api-db", `commit failed, ${rolledBack} rolled back`, { back: true, tone: "fail", ms: 320 });
  await ctx.hop("c-client-api", "500 Internal Server Error", { back: true, tone: "fail", ms: 420 });
  ctx.mark("client", `order ${order} failed`, "fail");
  return order;
}

async function lostConnection(run: Run, order: number): Promise<number> {
  await run.ctx.hop("c-client-api", "connection lost", { back: true, tone: "fail", ms: 420 });
  run.ctx.mark("client", `no answer for order ${order}`, "fail");
  return order;
}

async function sell(run: Run, fault: Fault): Promise<number> {
  const { ctx, w } = run;
  const v = w.variant;
  const seat = w.nextSeat()!;
  const order = w.newOrder(seat);
  await ctx.hop("c-client-api", `POST /orders  seat ${seat}`, { tone: "write", ms: 420 });
  const tx = w.sales.begin();
  tx.orders.push(order);
  const sold = w.message("TicketSold", order);
  if (usesOutbox(v)) {
    tx.outbox.push(sold);
    await ctx.hop("c-api-db", `insert order ${order.id} and its outbox row, commit`, { tone: "write", ms: 320 });
    if (fault === "commit") return rejectCommit(run, order.id, "both rows");
    w.sales.commit(tx);
    paint(ctx, w, "sales-db", "write");
    paint(ctx, w, "relay", "event");
    await ctx.hop("c-api-db", "committed", { back: true, tone: "write", ms: 320 });
  } else if (v === "after") {
    await ctx.hop("c-api-db", `insert order ${order.id}, commit`, { tone: "write", ms: 320 });
    if (fault === "commit") return rejectCommit(run, order.id, "order");
    w.sales.commit(tx);
    paint(ctx, w, "sales-db", "write");
    await ctx.hop("c-api-db", "committed", { back: true, tone: "write", ms: 320 });
    if (fault === "crash") {
      ctx.note("the Tickets API process stops before publishing", "fail");
      return lostConnection(run, order.id);
    }
    await ctx.hop("e-api-broker", `publish ${named(sold)}`, { tone: "event", ms: 420 });
    publish(run, sold);
  } else {
    await ctx.hop("c-api-db", `begin, insert order ${order.id}`, { tone: "write", ms: 320 });
    await ctx.hop("e-api-broker", `publish ${named(sold)}`, { tone: "event", ms: 420 });
    publish(run, sold);
    if (fault === "crash") {
      ctx.note("the Tickets API process stops before the commit", "fail");
      ctx.note(`connection closed, order ${order.id} rolled back`, "fail");
      return lostConnection(run, order.id);
    }
    await ctx.hop("c-api-db", "commit", { tone: "write", ms: 320 });
    if (fault === "commit") return rejectCommit(run, order.id, "order");
    w.sales.commit(tx);
    paint(ctx, w, "sales-db", "write");
    await ctx.hop("c-api-db", "committed", { back: true, tone: "write", ms: 320 });
  }
  await ctx.hop("c-client-api", `201 Created  order ${order.id}, ${seat}`, { back: true, tone: "ok", ms: 420 });
  ctx.mark("client", `order ${order.id}, ${seat} sold`, "ok");
  return order.id;
}

async function refund(run: Run, id: number): Promise<void> {
  const { ctx, w } = run;
  const v = w.variant;
  const order = w.sales.orders.get(id)!;
  await ctx.hop("c-client-api", `POST /orders/${id}/refund`, { tone: "write", ms: 420 });
  const tx = w.sales.begin();
  tx.refunds.push(id);
  const refunded = w.message("TicketRefunded", order);
  if (usesOutbox(v)) {
    tx.outbox.push(refunded);
    await ctx.hop("c-api-db", `mark order ${id} refunded, add outbox row, commit`, { tone: "write", ms: 320 });
    w.sales.commit(tx);
    paint(ctx, w, "sales-db", "write");
    paint(ctx, w, "relay", "event");
    await ctx.hop("c-api-db", "committed", { back: true, tone: "write", ms: 320 });
  } else if (v === "after") {
    await ctx.hop("c-api-db", `mark order ${id} refunded, commit`, { tone: "write", ms: 320 });
    w.sales.commit(tx);
    paint(ctx, w, "sales-db", "write");
    await ctx.hop("c-api-db", "committed", { back: true, tone: "write", ms: 320 });
    await ctx.hop("e-api-broker", `publish ${named(refunded)}`, { tone: "event", ms: 420 });
    publish(run, refunded);
  } else {
    await ctx.hop("c-api-db", `begin, mark order ${id} refunded`, { tone: "write", ms: 320 });
    await ctx.hop("e-api-broker", `publish ${named(refunded)}`, { tone: "event", ms: 420 });
    publish(run, refunded);
    await ctx.hop("c-api-db", "commit", { tone: "write", ms: 320 });
    w.sales.commit(tx);
    paint(ctx, w, "sales-db", "write");
    await ctx.hop("c-api-db", "committed", { back: true, tone: "write", ms: 320 });
  }
  await ctx.hop("c-client-api", `200 OK  order ${id} refunded`, { back: true, tone: "ok", ms: 420 });
  ctx.mark("client", `order ${id} refunded`, "ok");
}

async function begin(ctx: RunContext): Promise<Run> {
  await ctx.wait(0);
  const v = ctx.variant as VariantId;
  const w = new World(v);
  worlds.set(v, w);
  paint(ctx, w);
  return { ctx, w, inflight: new Set() };
}

async function finish(run: Run, orders: readonly number[]): Promise<void> {
  await settle(run);
  for (const f of run.w.findings(orders)) run.ctx.note(f.text, f.ok ? "ok" : "fail");
  paint(run.ctx, run.w);
}

async function sellScenario(ctx: RunContext): Promise<void> {
  const run = await begin(ctx);
  const id = await sell(run, "none");
  if (usesOutbox(run.w.variant)) await relay(run, false);
  await finish(run, [id]);
}

async function commitScenario(ctx: RunContext): Promise<void> {
  const run = await begin(ctx);
  const id = await sell(run, "commit");
  if (usesOutbox(run.w.variant)) await relay(run, false);
  await finish(run, [id]);
}

async function crashScenario(ctx: RunContext): Promise<void> {
  const run = await begin(ctx);
  const id = await sell(run, "crash");
  if (usesOutbox(run.w.variant)) {
    const crashed = await relay(run, true);
    if (crashed) {
      await ctx.wait(RESTART_MS);
      run.w.relayUp = true;
      ctx.note("the relay restarts and polls again", "event");
      ctx.mark("relay", run.w.relayMark(), "event");
      await relay(run, false);
    }
  }
  await finish(run, [id]);
}

async function refundScenario(ctx: RunContext): Promise<void> {
  const run = await begin(ctx);
  const id = await sell(run, "none");
  await refund(run, id);
  if (usesOutbox(run.w.variant)) await relay(run, false);
  await finish(run, [id]);
}

export const runtime: BlueprintRuntime = {
  scenarios: { sell: sellScenario, commit: commitScenario, crash: crashScenario, refund: refundScenario },
  reset,
  marks: (variant) => worlds.get(variant as VariantId)?.marks() ?? {},
};
