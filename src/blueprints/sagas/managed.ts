import type { RunContext } from "../kit/types";
import { HOP, LOST, PAUSE, QUICK, markProvider, type Flow } from "./common";
import { AMOUNT, CALL_TIMEOUT, HOLD_SECONDS, LATE_ANSWER, ORDER, SEATS, clock, seatList } from "./model";
import { decide, type Command, type Message, type MessageType } from "./process";
import { ManagedWorld } from "./world";

const ROUTES: Readonly<Record<MessageType, string>> = {
  "order placed": "e-sales-pm",
  "payment captured": "e-pay-pm",
  "payment declined": "e-pay-pm",
  "payment refunded": "e-pay-pm",
  "tickets issued": "e-entry-pm",
  deadline: "e-sched-pm",
};

function markDue(ctx: RunContext, w: ManagedWorld): void {
  const waits = w.row?.step === "paying" && w.now < w.row.due;
  ctx.mark("scheduler", waits ? `${ORDER} due ${clock(w.row!.due)}` : "", "event");
}

async function deliver(ctx: RunContext, w: ManagedWorld, msg: Message): Promise<void> {
  await ctx.hop(ROUTES[msg.type], `message ${msg.id}, ${msg.type}, order ${msg.order}`, { ms: HOP, tone: "event", carry: msg.type });
  const d = decide(w.row, msg, w.now);
  if (d.outcome === "duplicate") {
    await ctx.hop("c-pm-db", `message ${msg.id} was handled before`, { back: true, ms: QUICK, tone: "read", carry: `${msg.id} is known` });
    w.last = { id: msg.id, outcome: d.outcome };
    ctx.mark("pm", `message ${msg.id} handled before, ignored`, "read");
    return;
  }
  if (!d.row) return;
  await ctx.hop("c-pm-db", `${d.row.step}, version ${d.row.version}`, { ms: QUICK, tone: "write", carry: `version ${d.row.version}` });
  w.row = d.row;
  w.last = { id: msg.id, outcome: d.outcome };
  markDue(ctx, w);
  if (d.outcome === "ignored") {
    ctx.mark("pm", `${msg.type} ignored`, "read");
    return;
  }
  if (w.redeliver === msg.type) {
    w.redeliver = null;
    await ctx.wait(QUICK);
    await deliver(ctx, w, msg);
  }
  for (const command of d.commands) await execute(ctx, w, command);
}

async function execute(ctx: RunContext, w: ManagedWorld, { type, seats }: Command): Promise<void> {
  if (type === "charge") return charge(ctx, w);
  if (type === "refund") return refund(ctx, w);
  if (type === "issue tickets") {
    await ctx.hop("c-pm-entry", `issue tickets for ${seatList(seats ?? [])}`, { ms: HOP, tone: "write", carry: type });
    if (w.commit("entry", "tickets", `${SEATS.length} tickets issued`, () => w.entry.issue(ORDER, seats))) await deliver(ctx, w, w.message("tickets issued", ORDER));
    return;
  }
  if (type === "confirm order") {
    await ctx.hop("c-pm-sales", `confirm order ${ORDER}`, { ms: HOP, tone: "write", carry: type });
    if (w.commit("sales", "confirmed", "order confirmed", () => w.sales.confirm(ORDER))) ctx.mark("client", `${ORDER} confirmed`, "ok");
    return;
  }
  await ctx.hop("c-pm-sales", `cancel order ${ORDER}`, { ms: HOP, tone: "read", carry: type });
  if (w.commit("sales", "cancelled", "order cancelled", () => w.sales.cancel(ORDER, "cancelled"), { undoes: "placed" })) ctx.mark("client", `${ORDER} cancelled`, "fail");
}

async function charge(ctx: RunContext, w: ManagedWorld): Promise<void> {
  await ctx.hop("c-pm-pay", `charge ${AMOUNT}`, { ms: HOP, tone: "write", carry: `charge ${AMOUNT}` });
  if (!w.commit("payments", "started", "charge started", () => w.payments.start(ORDER))) return;
  await ctx.hop("c-pay-prov", `charge ${AMOUNT}, key ${ORDER}`, { ms: HOP, tone: "write", carry: `charge ${AMOUNT}` });
  const result = w.provider.charge(ORDER);
  markProvider(ctx, w);
  if (!w.provider.answers) {
    await ctx.hop("c-pay-prov", `no answer after ${CALL_TIMEOUT} s`, { back: true, ms: LOST, tone: "fail", carry: `no answer after ${CALL_TIMEOUT} s` });
    w.commit("payments", "unknown", "no answer, unknown", () => w.payments.set(ORDER, "unknown"), { failed: true });
    return;
  }
  await ctx.hop("c-pay-prov", result, { back: true, ms: HOP, tone: result === "captured" ? "write" : "fail", carry: result });
  if (result === "captured") w.commit("payments", "captured", "payment captured", () => w.payments.set(ORDER, "captured"));
  else w.commit("payments", "declined", "card declined", () => w.payments.set(ORDER, "declined"), { failed: true });
  await deliver(ctx, w, w.message(result === "captured" ? "payment captured" : "payment declined", ORDER));
}

async function refund(ctx: RunContext, w: ManagedWorld): Promise<void> {
  await ctx.hop("c-pm-pay", `refund ${AMOUNT}`, { ms: HOP, tone: "read", carry: `refund ${AMOUNT}` });
  await ctx.hop("c-pay-prov", `refund ${AMOUNT}, key ${ORDER}`, { ms: HOP, tone: "read", carry: `refund ${AMOUNT}` });
  if (!w.provider.refund(ORDER)) return;
  markProvider(ctx, w);
  await ctx.hop("c-pay-prov", "refunded", { back: true, ms: HOP, tone: "read", carry: "refunded" });
  w.commit("payments", "refunded", "payment refunded", () => w.payments.set(ORDER, "refunded"), { undoes: "captured" });
  await deliver(ctx, w, w.message("payment refunded", ORDER));
}

async function deadline(ctx: RunContext, w: ManagedWorld): Promise<void> {
  await ctx.wait(PAUSE);
  w.now = HOLD_SECONDS;
  await deliver(ctx, w, w.message("deadline", ORDER));
}

export const managed: Flow<ManagedWorld> = {
  start: (scenario) => new ManagedWorld(scenario),
  async run(ctx, w, scenario) {
    await ctx.hop("c-client-sales", `buy ${seatList(SEATS)}`, { ms: HOP, tone: "write", carry: `buy ${seatList(SEATS)}` });
    w.commit("sales", "placed", "order placed", () => w.sales.place(ORDER, SEATS, w.now));
    ctx.mark("client", `${ORDER} pending`, "write");
    await deliver(ctx, w, w.message("order placed", ORDER, SEATS));
    if (scenario === "order" || scenario === "timeout") await deadline(ctx, w);
    if (scenario !== "timeout") return;
    await ctx.wait(PAUSE);
    w.now = LATE_ANSWER;
    await ctx.hop("e-prov-pay", `captured ${AMOUNT}, key ${ORDER}`, { ms: LOST, tone: "event", carry: `captured ${AMOUNT}` });
    w.commit("payments", "captured", "payment captured", () => w.payments.set(ORDER, "captured"));
    await deliver(ctx, w, w.message("payment captured", ORDER));
  },
};
