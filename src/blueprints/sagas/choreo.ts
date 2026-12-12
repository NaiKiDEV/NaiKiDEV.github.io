import type { RunContext } from "../kit/types";
import { HOP, PAUSE, QUICK, type Flow, type Scenario } from "./common";
import { AMOUNT, CALL_TIMEOUT, Entry, HOLD_SECONDS, LATE_ANSWER, ORDER, Payments, Provider, SEATS, Sales, clock, seatList, type ProviderMode } from "./model";

class World {
  readonly sales = new Sales();
  readonly payments = new Payments();
  readonly entry = new Entry();
  readonly provider: Provider;
  now = 0;

  constructor(mode: ProviderMode) {
    this.provider = new Provider(mode);
  }
}

let w = new World("approve");

const modes: Record<Scenario, ProviderMode> = { order: "approve", declined: "decline", timeout: "lose-answer", twice: "approve" };

function marks(): Record<string, string> {
  return {
    client: "",
    sales: w.sales.mark(),
    payments: w.payments.mark(),
    entry: w.entry.mark(),
    provider: w.provider.mark(),
  };
}

async function place(ctx: RunContext): Promise<void> {
  await ctx.hop("c-client-sales", `POST /orders  ${seatList(SEATS)}`, { ms: HOP, tone: "write" });
  const order = w.sales.place(ORDER, SEATS, w.now);
  ctx.mark("sales", w.sales.mark(), "write");
  await ctx.hop("c-client-sales", `202 Accepted, order ${ORDER} pending`, { back: true, ms: HOP, tone: "write" });
  ctx.mark("client", `202, order ${ORDER} pending`, "write");
  ctx.note(`Sales holds ${seatList(SEATS)} until ${clock(order.holdUntil)}`, "write");
}

async function charge(ctx: RunContext): Promise<"captured" | "declined" | "unknown"> {
  const payment = w.payments.start(ORDER);
  ctx.mark("payments", w.payments.mark(), "write");
  await ctx.hop("c-pay-prov", `charge ${AMOUNT}, key ${ORDER}`, { ms: HOP, tone: "write" });
  const result = w.provider.charge(ORDER);
  if (!w.provider.answers()) {
    await ctx.hop("c-pay-prov", `no answer after ${CALL_TIMEOUT} s`, { back: true, ms: HOP * 2, tone: "fail" });
    payment.status = "unknown";
    ctx.mark("payments", w.payments.mark(), "fail");
    ctx.note(`charge for ${ORDER} recorded as unknown`, "fail");
    return "unknown";
  }
  await ctx.hop("c-pay-prov", result, { back: true, ms: HOP, tone: result === "captured" ? "write" : "fail" });
  payment.status = result;
  ctx.mark("payments", w.payments.mark(), result === "captured" ? "write" : "fail");
  ctx.mark("provider", w.provider.mark(), result === "captured" ? "write" : "fail");
  return result;
}

async function placedEvents(ctx: RunContext): Promise<"captured" | "declined" | "unknown"> {
  const [, result] = await Promise.all([
    (async () => {
      await ctx.hop("e-sales-entry", `order placed, ${seatList(SEATS)}`, { ms: HOP, tone: "event" });
      w.entry.expect(ORDER, SEATS);
      ctx.mark("entry", w.entry.mark(), "event");
    })(),
    (async () => {
      await ctx.hop("e-sales-pay", `order placed, ${AMOUNT}`, { ms: HOP, tone: "event" });
      return charge(ctx);
    })(),
  ]);
  return result;
}

async function capturedAtEntry(ctx: RunContext, again = false): Promise<boolean> {
  await ctx.hop("e-pay-entry", again ? "payment captured, delivered again" : "payment captured", { ms: HOP, tone: "event" });
  const r = w.entry.issue(ORDER);
  if (!r.issued) {
    ctx.note(`Entry already issued tickets for ${ORDER}, ignored`, "read");
    return false;
  }
  ctx.mark("entry", w.entry.mark(), "ok");
  return true;
}

async function ticketsAtSales(ctx: RunContext): Promise<void> {
  await ctx.hop("e-entry-sales", `tickets issued for ${ORDER}`, { ms: HOP, tone: "event" });
  if (w.sales.confirm(ORDER)) {
    ctx.mark("sales", w.sales.mark(), "ok");
    ctx.note(`order ${ORDER} confirmed`, "ok");
  } else {
    ctx.note(`order ${ORDER} is ${w.sales.status(ORDER)}, ignored`, "read");
  }
}

async function deadline(ctx: RunContext): Promise<string[]> {
  w.now = HOLD_SECONDS;
  await ctx.hop("e-sched-sales", `${clock(w.now)}, hold deadline for ${ORDER}`, { ms: HOP, tone: "event" });
  const status = w.sales.status(ORDER);
  const released = w.sales.cancel(ORDER, "expired");
  if (released.length === 0) {
    ctx.note(`order ${ORDER} is ${status}, deadline ignored`, "read");
    return [];
  }
  ctx.mark("sales", w.sales.mark(), "fail");
  ctx.note(`order ${ORDER} expired, ${seatList(released)} released`, "fail");
  return released;
}

async function happy(ctx: RunContext, twice: boolean): Promise<void> {
  await place(ctx);
  const result = await placedEvents(ctx);
  if (result !== "captured") return;
  await capturedAtEntry(ctx);
  if (twice) {
    await ctx.wait(QUICK);
    await capturedAtEntry(ctx, true);
  }
  await ticketsAtSales(ctx);
  if (twice) return;
  await ctx.wait(PAUSE);
  await deadline(ctx);
}

async function declined(ctx: RunContext): Promise<void> {
  await place(ctx);
  const result = await placedEvents(ctx);
  if (result !== "declined") return;
  await ctx.hop("e-pay-sales", "payment declined", { ms: HOP, tone: "event" });
  const released = w.sales.cancel(ORDER, "cancelled");
  ctx.mark("sales", w.sales.mark(), "fail");
  ctx.note(`order ${ORDER} cancelled, ${seatList(released)} released`, "fail");
  if (w.entry.waiting.has(ORDER)) {
    ctx.note(`Entry still waits for a payment for ${ORDER}`, "fail");
    ctx.mark("entry", w.entry.mark(), "fail");
  }
}

async function timeout(ctx: RunContext): Promise<void> {
  await place(ctx);
  const result = await placedEvents(ctx);
  if (result !== "unknown") return;
  await ctx.wait(PAUSE);
  const released = await deadline(ctx);
  if (released.length === 0) return;
  await ctx.hop("e-sales-pay", "order expired", { ms: HOP, tone: "event" });
  const payment = w.payments.records.get(ORDER)!;
  payment.orderEnded = true;
  ctx.note(`Payments notes ${ORDER} expired, charge ${payment.status}`, "read");
  await ctx.wait(PAUSE);
  w.now = LATE_ANSWER;
  await ctx.hop("e-prov-pay", `${clock(w.now)}, captured ${AMOUNT}, key ${ORDER}`, { ms: HOP * 2, tone: "event" });
  payment.status = "captured";
  ctx.mark("payments", w.payments.mark(), "event");
  ctx.mark("provider", w.provider.mark(), "fail");
  if (!payment.orderEnded) return;
  await ctx.hop("c-pay-prov", `refund ${AMOUNT}, key ${ORDER}`, { ms: HOP, tone: "write" });
  const ok = w.provider.refund(ORDER);
  await ctx.hop("c-pay-prov", ok ? "refunded" : "refund refused", { back: true, ms: HOP, tone: ok ? "ok" : "fail" });
  if (ok) payment.status = "refunded";
  ctx.mark("payments", w.payments.mark(), ok ? "ok" : "fail");
  ctx.mark("provider", w.provider.mark(), ok ? "ok" : "fail");
  ctx.note(`${ORDER} expired, so Payments refunds it`, "ok");
}

export const choreo: Flow = {
  reset(scenario) {
    w = new World(modes[scenario]);
  },
  async run(ctx, scenario) {
    if (scenario === "order") await happy(ctx, false);
    else if (scenario === "twice") await happy(ctx, true);
    else if (scenario === "declined") await declined(ctx);
    else await timeout(ctx);
  },
  marks,
};
