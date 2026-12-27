import type { RunContext } from "../kit/types";
import { HOP, LOST, PAUSE, markProvider, type Flow } from "./common";
import { AMOUNT, CALL_TIMEOUT, HOLD_SECONDS, LATE_ANSWER, ORDER, SEATS, clock, seatList } from "./model";
import { subscribers } from "./rules";
import { ChoreoWorld, type Context, type Trigger } from "./world";

const wanted = seatList(SEATS);

const SOURCES: Readonly<Record<Trigger, Context | "scheduler">> = {
  "order placed": "sales",
  "order expired": "sales",
  "payment captured": "payments",
  "payment declined": "payments",
  "tickets issued": "entry",
  deadline: "scheduler",
};

const ROUTES: Readonly<Record<string, string>> = {
  "sales: payments": "e-sales-pay",
  "sales: entry": "e-sales-entry",
  "payments: sales": "e-pay-sales",
  "payments: entry": "e-pay-entry",
  "entry: sales": "e-entry-sales",
  "scheduler: sales": "e-sched-sales",
};

type Handler = (ctx: RunContext, w: ChoreoWorld) => Promise<void>;

export const HANDLERS: Readonly<Record<string, Handler>> = {
  "payments: order placed": charge,
  "payments: order expired": async (ctx, w) => {
    w.commit("payments", "ended", "expiry noted", () => w.payments.endOrder(ORDER));
    if (w.payments.records.get(ORDER)?.status === "captured") await refund(ctx, w);
  },
  "entry: order placed": async (_ctx, w) => {
    w.commit("entry", "noted", "seats noted", () => w.entry.expect(ORDER, SEATS));
  },
  "entry: payment captured": async (ctx, w) => {
    const issued = w.commit("entry", "tickets", `${SEATS.length} tickets issued`, () => w.entry.issue(ORDER, w.entry.waiting.get(ORDER)));
    if (issued) await publish(ctx, w, "tickets issued");
    else ctx.mark("entry", "already issued", "read");
  },
  "sales: tickets issued": async (ctx, w) => {
    if (w.commit("sales", "confirmed", "order confirmed", () => w.sales.confirm(ORDER))) ctx.mark("client", `${ORDER} confirmed`, "ok");
  },
  "sales: payment declined": async (ctx, w) => {
    if (w.commit("sales", "cancelled", "order cancelled", () => w.sales.cancel(ORDER, "cancelled"), { undoes: "placed" })) ctx.mark("client", `${ORDER} cancelled`, "fail");
  },
  "sales: deadline": async (ctx, w) => {
    const expired = w.commit("sales", "expired", "order expired", () => w.sales.cancel(ORDER, "expired"), { undoes: "placed" });
    if (!expired) return ctx.mark("sales", "deadline ignored", "read");
    ctx.mark("client", `${ORDER} expired`, "fail");
    await publish(ctx, w, "order expired");
  },
};

async function publish(ctx: RunContext, w: ChoreoWorld, event: Trigger): Promise<void> {
  await Promise.all(
    subscribers(event).map(async (context) => {
      await ctx.hop(ROUTES[`${SOURCES[event]}: ${context}`]!, `${event}, order ${ORDER}`, { ms: HOP, tone: "event", carry: event });
      w.fired.add(`${context}: ${event}`);
      await HANDLERS[`${context}: ${event}`]!(ctx, w);
    }),
  );
}

async function charge(ctx: RunContext, w: ChoreoWorld): Promise<void> {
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
  if (result === "captured") {
    w.commit("payments", "captured", "payment captured", () => w.payments.set(ORDER, "captured"));
    await publish(ctx, w, "payment captured");
  } else {
    w.commit("payments", "declined", "card declined", () => w.payments.set(ORDER, "declined"), { failed: true });
    await publish(ctx, w, "payment declined");
  }
}

async function refund(ctx: RunContext, w: ChoreoWorld): Promise<void> {
  await ctx.hop("c-pay-prov", `refund ${AMOUNT}, key ${ORDER}`, { ms: HOP, tone: "read", carry: `refund ${AMOUNT}` });
  if (!w.provider.refund(ORDER)) return;
  markProvider(ctx, w);
  await ctx.hop("c-pay-prov", "refunded", { back: true, ms: HOP, tone: "read", carry: "refunded" });
  w.commit("payments", "refunded", "payment refunded", () => w.payments.set(ORDER, "refunded"), { undoes: "captured" });
}

async function place(ctx: RunContext, w: ChoreoWorld): Promise<void> {
  await ctx.hop("c-client-sales", `buy ${wanted}`, { ms: HOP, tone: "write", carry: `buy ${wanted}` });
  w.commit("sales", "placed", "order placed", () => w.sales.place(ORDER, SEATS, w.now));
  ctx.mark("scheduler", `${ORDER} due ${clock(HOLD_SECONDS)}`, "event");
  ctx.mark("client", `${ORDER} pending`, "write");
  await publish(ctx, w, "order placed");
}

async function deadline(ctx: RunContext, w: ChoreoWorld): Promise<void> {
  await ctx.wait(PAUSE);
  w.now = HOLD_SECONDS;
  ctx.mark("scheduler", "");
  await publish(ctx, w, "deadline");
}

async function lateCapture(ctx: RunContext, w: ChoreoWorld): Promise<void> {
  await ctx.wait(PAUSE);
  w.now = LATE_ANSWER;
  await ctx.hop("e-prov-pay", `captured ${AMOUNT}, key ${ORDER}`, { ms: LOST, tone: "event", carry: `captured ${AMOUNT}` });
  w.commit("payments", "captured", "payment captured", () => w.payments.set(ORDER, "captured"));
  if (w.payments.records.get(ORDER)?.orderEnded) await refund(ctx, w);
  else await publish(ctx, w, "payment captured");
}

export const choreo: Flow<ChoreoWorld> = {
  start: (scenario) => new ChoreoWorld(scenario),
  async run(ctx, w, scenario) {
    await place(ctx, w);
    if (scenario === "order") await deadline(ctx, w);
    if (scenario === "twice") {
      await ctx.wait(PAUSE);
      await publish(ctx, w, "payment captured");
    }
    if (scenario === "timeout") {
      await deadline(ctx, w);
      await lateCapture(ctx, w);
    }
    if (w.entry.waiting.has(ORDER)) ctx.mark("entry", "never told", "fail");
  },
};
