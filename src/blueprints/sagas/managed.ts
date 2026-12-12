import type { RunContext, Tone } from "../kit/types";
import { HOP, PAUSE, QUICK, type Flow, type Scenario } from "./common";
import {
  AMOUNT,
  CALL_TIMEOUT,
  Entry,
  HOLD_SECONDS,
  LATE_ANSWER,
  ORDER,
  Payments,
  Provider,
  SEATS,
  Sales,
  clock,
  decide,
  seatList,
  type Command,
  type Message,
  type MessageType,
  type ProcessRow,
  type ProviderMode,
} from "./model";

class World {
  readonly sales = new Sales();
  readonly payments = new Payments();
  readonly entry = new Entry();
  readonly provider: Provider;
  readonly store = new Map<number, ProcessRow>();
  now = 0;
  nextId = 1;
  redeliver: MessageType | null = null;

  constructor(mode: ProviderMode) {
    this.provider = new Provider(mode);
  }
}

let w = new World("approve");

const modes: Record<Scenario, ProviderMode> = { order: "approve", declined: "decline", timeout: "lose-answer", twice: "approve" };

function rowMark(): string {
  const row = w.store.get(ORDER);
  return row ? `${row.order} ${row.step}, version ${row.version}` : "no process yet";
}

function dueMark(): string {
  const row = w.store.get(ORDER);
  return row && row.step === "paying" && w.now < row.due ? `${row.order} due ${clock(row.due)}` : "nothing due";
}

function marks(): Record<string, string> {
  return {
    client: "",
    sales: w.sales.mark(),
    payments: w.payments.mark(),
    entry: w.entry.mark(),
    provider: w.provider.mark(),
    "pm-db": rowMark(),
    scheduler: dueMark(),
  };
}

const message = (type: MessageType, seats?: readonly string[]): Message => ({ id: w.nextId++, type, order: ORDER, seats });

async function deliver(ctx: RunContext, arrow: string, msg: Message, label: string): Promise<void> {
  await ctx.hop(arrow, label, { ms: HOP, tone: "event" });
  const before = w.store.get(msg.order);
  const d = decide(before, msg, w.now);
  if (d.outcome === "duplicate") {
    ctx.note("message id already handled, ignored", "read");
    return;
  }
  if (!d.row) {
    ctx.note(`no process for ${msg.order}, ignored`, "read");
    return;
  }
  const label2 = d.outcome === "ignored" ? `message recorded, still ${d.row.step}` : `${d.row.step}, version ${d.row.version}`;
  await ctx.hop("c-pm-db", label2, { ms: QUICK, tone: "write" });
  w.store.set(msg.order, d.row);
  ctx.mark("pm-db", rowMark(), d.outcome === "ignored" ? "read" : "write");
  ctx.mark("scheduler", dueMark(), "write");
  if (d.outcome === "ignored") {
    ctx.note(`process is ${before?.step}, ${msg.type} ignored`, "read");
    return;
  }
  if (w.redeliver === msg.type) {
    w.redeliver = null;
    await ctx.wait(QUICK);
    await deliver(ctx, arrow, msg, `${label}, delivered again`);
  }
  for (const cmd of d.commands) await execute(ctx, cmd);
}

async function execute(ctx: RunContext, cmd: Command): Promise<void> {
  switch (cmd.type) {
    case "charge":
      return chargeCommand(ctx);
    case "issue tickets": {
      const seats = cmd.seats ?? [];
      await ctx.hop("c-pm-entry", `issue tickets ${seatList(seats)}`, { ms: HOP, tone: "write" });
      const r = w.entry.issue(cmd.order, seats);
      ctx.mark("entry", w.entry.mark(), r.issued ? "write" : "read");
      return deliver(ctx, "e-entry-pm", message("tickets issued"), `tickets issued for ${cmd.order}`);
    }
    case "confirm order": {
      await ctx.hop("c-pm-sales", `confirm order ${cmd.order}`, { ms: HOP, tone: "write" });
      w.sales.confirm(cmd.order);
      ctx.mark("sales", w.sales.mark(), "ok");
      ctx.note(`order ${cmd.order} confirmed`, "ok");
      return;
    }
    case "cancel order": {
      await ctx.hop("c-pm-sales", `cancel order ${cmd.order}`, { ms: HOP, tone: "fail" });
      const released = w.sales.cancel(cmd.order, "cancelled");
      ctx.mark("sales", w.sales.mark(), "fail");
      ctx.note(`order ${cmd.order} cancelled, ${released.length ? seatList(released) : "no seats"} released`, "fail");
      return;
    }
    case "refund":
      return refundCommand(ctx);
  }
}

async function chargeCommand(ctx: RunContext): Promise<void> {
  await ctx.hop("c-pm-pay", `charge ${AMOUNT}`, { ms: HOP, tone: "write" });
  const payment = w.payments.start(ORDER);
  ctx.mark("payments", w.payments.mark(), "write");
  await ctx.hop("c-pay-prov", `charge ${AMOUNT}, key ${ORDER}`, { ms: HOP, tone: "write" });
  const result = w.provider.charge(ORDER);
  if (!w.provider.answers()) {
    await ctx.hop("c-pay-prov", `no answer after ${CALL_TIMEOUT} s`, { back: true, ms: HOP * 2, tone: "fail" });
    payment.status = "unknown";
    ctx.mark("payments", w.payments.mark(), "fail");
    ctx.note(`charge for ${ORDER} recorded as unknown`, "fail");
    return;
  }
  const tone: Tone = result === "captured" ? "write" : "fail";
  await ctx.hop("c-pay-prov", result, { back: true, ms: HOP, tone });
  payment.status = result;
  ctx.mark("payments", w.payments.mark(), tone);
  ctx.mark("provider", w.provider.mark(), tone);
  await deliver(ctx, "e-pay-pm", message(result === "captured" ? "payment captured" : "payment declined"), result === "captured" ? `payment captured, ${AMOUNT}` : "payment declined");
}

async function refundCommand(ctx: RunContext): Promise<void> {
  await ctx.hop("c-pm-pay", `refund ${AMOUNT}`, { ms: HOP, tone: "fail" });
  await ctx.hop("c-pay-prov", `refund ${AMOUNT}, key ${ORDER}`, { ms: HOP, tone: "fail" });
  const ok = w.provider.refund(ORDER);
  await ctx.hop("c-pay-prov", ok ? "refunded" : "refund refused", { back: true, ms: HOP, tone: ok ? "ok" : "fail" });
  const payment = w.payments.start(ORDER);
  if (ok) payment.status = "refunded";
  ctx.mark("payments", w.payments.mark(), ok ? "ok" : "fail");
  ctx.mark("provider", w.provider.mark(), ok ? "ok" : "fail");
  if (ok) await deliver(ctx, "e-pay-pm", message("payment refunded"), `payment refunded, ${AMOUNT}`);
}

async function place(ctx: RunContext): Promise<void> {
  await ctx.hop("c-client-sales", `POST /orders  ${seatList(SEATS)}`, { ms: HOP, tone: "write" });
  w.sales.place(ORDER, SEATS, w.now);
  ctx.mark("sales", w.sales.mark(), "write");
  await ctx.hop("c-client-sales", `202 Accepted, order ${ORDER} pending`, { back: true, ms: HOP, tone: "write" });
  ctx.mark("client", `202, order ${ORDER} pending`, "write");
  await deliver(ctx, "e-sales-pm", message("order placed", SEATS), `order placed, ${seatList(SEATS)}, ${AMOUNT}`);
}

async function deadline(ctx: RunContext): Promise<void> {
  w.now = HOLD_SECONDS;
  await deliver(ctx, "e-sched-pm", message("deadline"), `${clock(w.now)}, deadline for ${ORDER}`);
}

async function lateCapture(ctx: RunContext): Promise<void> {
  w.now = LATE_ANSWER;
  await ctx.hop("e-prov-pay", `${clock(w.now)}, captured ${AMOUNT}, key ${ORDER}`, { ms: HOP * 2, tone: "event" });
  const payment = w.payments.start(ORDER);
  payment.status = "captured";
  ctx.mark("payments", w.payments.mark(), "event");
  ctx.mark("provider", w.provider.mark(), "fail");
  await deliver(ctx, "e-pay-pm", message("payment captured"), `payment captured, ${AMOUNT}`);
}

export const managed: Flow = {
  reset(scenario) {
    w = new World(modes[scenario]);
    if (scenario === "twice") w.redeliver = "payment captured";
  },
  async run(ctx, scenario) {
    await place(ctx);
    if (scenario === "order") {
      await ctx.wait(PAUSE);
      await deadline(ctx);
    } else if (scenario === "timeout") {
      await ctx.wait(PAUSE);
      await deadline(ctx);
      await ctx.wait(PAUSE);
      await lateCapture(ctx);
    }
  },
  marks,
};
