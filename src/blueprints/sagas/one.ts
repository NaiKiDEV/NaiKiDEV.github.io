import type { RunContext } from "../kit/types";
import { HOP, LOST, PAUSE, QUICK, markProvider, type Flow } from "./common";
import { AMOUNT, CALL_TIMEOUT, ORDER, SEATS, seatList } from "./model";
import { OneWorld, type Context } from "./world";

const COORDINATES: Readonly<Record<Context, string>> = { sales: "c-coord-sales", payments: "c-coord-pay", entry: "c-coord-entry" };
const REQUEST = "a3f9";
const wanted = seatList(SEATS);

async function finish(ctx: RunContext, w: OneWorld, outcome: "commit" | "roll back"): Promise<void> {
  const parts = [...w.votes.keys()];
  const all = (label: string, back = false): Promise<void[]> => Promise.all(parts.map((p) => ctx.hop(COORDINATES[p], label, { back, ms: HOP, tone: outcome === "commit" ? "write" : "fail", carry: label })));
  if (outcome === "commit") w.steps.commit = "sent";
  await ctx.hop("c-pm-coord", outcome, { ms: HOP, tone: outcome === "commit" ? "write" : "fail", carry: outcome });
  if (outcome === "commit") {
    await all("prepare");
    w.vote("prepared");
    await all("prepared", true);
    await all("commit");
    w.end("committed");
    w.steps.commit = "done";
    await ctx.hop("c-pm-coord", "committed", { back: true, ms: HOP, tone: "ok", carry: "committed" });
    return;
  }
  await all("roll back");
  w.end("rolled back");
  for (const key of ["hold", "issue"] as const) if (w.steps[key] !== "later") w.steps[key] = "undone";
  await ctx.hop("c-pm-coord", "rolled back", { back: true, ms: HOP, tone: "fail", carry: "rolled back" });
}

async function answer(ctx: RunContext, text: string, mark: string, tone: "ok" | "fail"): Promise<void> {
  await ctx.hop("c-client-pm", text, { back: true, ms: HOP, tone, carry: text });
  ctx.mark("client", mark, tone);
}

async function purchase(ctx: RunContext, w: OneWorld): Promise<void> {
  await ctx.hop("c-client-pm", `buy ${wanted}`, { ms: HOP, tone: "write", carry: `buy ${wanted}` });

  w.steps.hold = "sent";
  await ctx.hop("c-pm-sales", `hold ${wanted} for order ${ORDER}`, { ms: HOP, tone: "write", carry: `hold ${wanted}` });
  w.stage("sales", "order", "order confirmed", () => w.sales.place(ORDER, SEATS, w.now) && w.sales.confirm(ORDER));
  w.locked = true;
  await ctx.hop("c-pm-sales", "held, not committed", { back: true, ms: QUICK, tone: "write", carry: "held" });
  w.steps.hold = "done";

  w.steps.charge = "sent";
  await ctx.hop("c-pm-pay", `charge ${AMOUNT}`, { ms: HOP, tone: "write", carry: `charge ${AMOUNT}` });
  w.stage("payments", "charge", "charge started", () => w.payments.start(ORDER));
  await ctx.hop("c-pay-prov", `charge ${AMOUNT}, key ${ORDER}`, { ms: HOP, tone: "write", carry: `charge ${AMOUNT}` });
  const result = w.provider.charge(ORDER);
  markProvider(ctx, w);
  if (!w.provider.answers) {
    await ctx.hop("c-pay-prov", `no answer after ${CALL_TIMEOUT} s`, { back: true, ms: LOST, tone: "fail", carry: `no answer after ${CALL_TIMEOUT} s` });
    w.spend(w.provider.answerMs);
    w.steps.charge = "failed";
    await ctx.hop("c-pm-pay", "timed out", { back: true, ms: QUICK, tone: "fail", carry: "timed out" });
    await finish(ctx, w, "roll back");
    await answer(ctx, "504 Gateway Timeout", "timed out", "fail");
    await ctx.wait(PAUSE);
    await lateAnswer(ctx, w);
    return;
  }
  await ctx.hop("c-pay-prov", result, { back: true, ms: HOP, tone: result === "captured" ? "write" : "fail", carry: result });
  w.spend(w.provider.answerMs);
  if (result === "declined") {
    w.steps.charge = "failed";
    await ctx.hop("c-pm-pay", "card declined", { back: true, ms: QUICK, tone: "fail", carry: "card declined" });
    await finish(ctx, w, "roll back");
    await answer(ctx, "402 Payment Required", "declined", "fail");
    return;
  }
  w.stage("payments", "charge", "payment captured", () => w.payments.set(ORDER, "captured"));
  await ctx.hop("c-pm-pay", "captured, not committed", { back: true, ms: QUICK, tone: "write", carry: "captured" });
  w.steps.charge = "done";

  w.steps.issue = "sent";
  await ctx.hop("c-pm-entry", `issue tickets for ${wanted}`, { ms: HOP, tone: "write", carry: `tickets for ${wanted}` });
  w.stage("entry", "tickets", `${SEATS.length} tickets issued`, () => w.entry.issue(ORDER, SEATS));
  await ctx.hop("c-pm-entry", "issued, not committed", { back: true, ms: QUICK, tone: "write", carry: "issued" });
  w.steps.issue = "done";

  await finish(ctx, w, "commit");
  w.requests.set(REQUEST, ORDER);
  await answer(ctx, `order ${ORDER} confirmed`, `order ${ORDER}`, "ok");
}

async function lateAnswer(ctx: RunContext, w: OneWorld): Promise<void> {
  await ctx.hop("e-prov-pay", `captured ${AMOUNT}, key ${ORDER}`, { ms: LOST, tone: "event", carry: `captured ${AMOUNT}` });
  if (!w.payments.records.has(ORDER)) ctx.mark("payments", `no payment ${ORDER}`, "fail");
}

async function retry(ctx: RunContext, w: OneWorld): Promise<void> {
  await ctx.wait(PAUSE);
  await ctx.hop("c-client-pm", `buy ${wanted}, sent again`, { ms: HOP, tone: "write", carry: `buy ${wanted} again` });
  const known = w.requests.get(REQUEST);
  if (known === undefined) return purchase(ctx, w);
  ctx.mark("pm", "same request, same answer", "read");
  await answer(ctx, `order ${known} confirmed`, `order ${known}`, "ok");
}

export const one: Flow<OneWorld> = {
  start: (scenario) => new OneWorld(scenario),
  async run(ctx, w, scenario) {
    await purchase(ctx, w);
    if (scenario === "twice") await retry(ctx, w);
  },
};
