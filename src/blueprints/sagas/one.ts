import type { RunContext } from "../kit/types";
import { HOP, PAUSE, QUICK, paint, type Flow, type Scenario } from "./common";
import { AMOUNT, CALL_TIMEOUT, Entry, ORDER, Payments, Provider, SEATS, Sales, seatList, type ProviderMode } from "./model";

type Part = "sales" | "payments" | "entry";

const COORD: Record<Part, string> = { sales: "c-coord-sales", payments: "c-coord-pay", entry: "c-coord-entry" };
const DB_MS = 15;
const PROVIDER_MS = 1200;
const REQUEST_KEY = "a3f9";

interface Tx {
  staged: Map<Part, (() => void)[]>;
  lockedAt: number;
}

class World {
  readonly sales = new Sales();
  readonly payments = new Payments();
  readonly entry = new Entry();
  readonly provider: Provider;
  readonly requests = new Map<string, number>();
  ms = 0;
  locked = false;

  constructor(mode: ProviderMode) {
    this.provider = new Provider(mode);
  }
}

let w = new World("approve");

const modes: Record<Scenario, ProviderMode> = { order: "approve", declined: "decline", timeout: "lose-answer", twice: "approve" };

function marks(): Record<string, string> {
  return {
    client: "",
    sales: w.locked ? `${SEATS.join(" ")} locked` : w.sales.mark(),
    payments: w.payments.mark(),
    entry: w.entry.mark(),
    provider: w.provider.mark(),
  };
}

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

function stage(tx: Tx, part: Part, change: () => void): void {
  const list = tx.staged.get(part) ?? [];
  list.push(change);
  tx.staged.set(part, list);
}

async function finish(ctx: RunContext, tx: Tx, outcome: "commit" | "roll back"): Promise<void> {
  const parts = [...tx.staged.keys()];
  await ctx.hop("c-pm-coord", outcome, { ms: QUICK, tone: outcome === "commit" ? "write" : "fail" });
  if (outcome === "commit") {
    await Promise.all(parts.map((p) => ctx.hop(COORD[p], "prepare", { ms: HOP })));
    await Promise.all(parts.map((p) => ctx.hop(COORD[p], "prepared, ready to commit", { back: true, ms: HOP })));
    await Promise.all(parts.map((p) => ctx.hop(COORD[p], "commit", { ms: HOP })));
    w.ms += DB_MS * 3;
    for (const p of parts) for (const change of tx.staged.get(p) ?? []) change();
  } else {
    await Promise.all(parts.map((p) => ctx.hop(COORD[p], "roll back", { ms: HOP, tone: "fail" })));
    w.ms += DB_MS;
  }
  w.locked = false;
  paint(ctx, { ...marks(), client: "" });
  const tone = outcome === "commit" ? "ok" : "fail";
  await ctx.hop("c-pm-coord", outcome === "commit" ? "committed" : "rolled back", { back: true, ms: QUICK, tone });
  ctx.note(`${seatList(SEATS)} were locked for ${seconds(w.ms - tx.lockedAt)}`, "read");
}

async function purchase(ctx: RunContext): Promise<void> {
  await ctx.hop("c-client-pm", `POST /orders  ${seatList(SEATS)}`, { ms: HOP });
  await ctx.hop("c-pm-coord", "begin", { ms: QUICK });
  const tx: Tx = { staged: new Map(), lockedAt: w.ms };
  await ctx.hop("c-pm-coord", "transaction started", { back: true, ms: QUICK });

  await ctx.hop("c-pm-sales", `hold ${seatList(SEATS)} for ${ORDER}`, { ms: HOP });
  w.ms += DB_MS;
  w.locked = true;
  stage(tx, "sales", () => {
    w.sales.place(ORDER, SEATS, 0);
    w.sales.confirm(ORDER);
    w.requests.set(REQUEST_KEY, ORDER);
  });
  ctx.mark("sales", `${SEATS.join(" ")} locked`, "write");
  await ctx.hop("c-pm-sales", "held, not committed", { back: true, ms: HOP });

  await ctx.hop("c-pm-pay", `charge ${AMOUNT}`, { ms: HOP });
  stage(tx, "payments", () => {
    w.payments.start(ORDER);
  });
  w.ms += DB_MS;
  ctx.mark("payments", "charging", "write");
  await ctx.hop("c-pay-prov", `charge ${AMOUNT}, key ${ORDER}`, { ms: HOP });
  const result = w.provider.charge(ORDER);
  if (!w.provider.answers()) {
    w.ms += CALL_TIMEOUT * 1000;
    await ctx.hop("c-pay-prov", `no answer after ${CALL_TIMEOUT} s`, { back: true, ms: HOP * 2, tone: "fail" });
    await ctx.hop("c-pm-pay", "timed out", { back: true, ms: HOP, tone: "fail" });
    await finish(ctx, tx, "roll back");
    await ctx.hop("c-client-pm", "504 Gateway Timeout", { back: true, ms: HOP, tone: "fail" });
    ctx.mark("client", "504, try again", "fail");
    await ctx.wait(PAUSE);
    await lateAnswer(ctx);
    return;
  }
  w.ms += PROVIDER_MS;
  await ctx.hop("c-pay-prov", result, { back: true, ms: HOP, tone: result === "captured" ? "write" : "fail" });
  ctx.mark("provider", w.provider.mark(), result === "captured" ? "write" : "fail");
  if (result === "declined") {
    await ctx.hop("c-pm-pay", "card declined", { back: true, ms: HOP, tone: "fail" });
    await finish(ctx, tx, "roll back");
    await ctx.hop("c-client-pm", "402 Payment Required", { back: true, ms: HOP, tone: "fail" });
    ctx.mark("client", "402, card declined", "fail");
    return;
  }
  stage(tx, "payments", () => {
    w.payments.start(ORDER).status = "captured";
  });
  w.ms += DB_MS;
  ctx.mark("payments", `${AMOUNT} staged`, "write");
  await ctx.hop("c-pm-pay", "captured, not committed", { back: true, ms: HOP });

  await ctx.hop("c-pm-entry", `issue tickets ${seatList(SEATS)}`, { ms: HOP });
  stage(tx, "entry", () => {
    w.entry.issue(ORDER, SEATS);
  });
  w.ms += DB_MS;
  ctx.mark("entry", `${SEATS.length} tickets staged`, "write");
  await ctx.hop("c-pm-entry", "issued, not committed", { back: true, ms: HOP });

  await finish(ctx, tx, "commit");
  await ctx.hop("c-client-pm", `201 Created, order ${ORDER}`, { back: true, ms: HOP, tone: "ok" });
  ctx.mark("client", `201, order ${ORDER}`, "ok");
}

async function lateAnswer(ctx: RunContext): Promise<void> {
  await ctx.hop("e-prov-pay", `captured ${AMOUNT}, key ${ORDER}`, { ms: HOP * 2, tone: "event" });
  ctx.mark("provider", w.provider.mark(), "fail");
  if (w.payments.records.has(ORDER)) return;
  ctx.note(`${AMOUNT} taken, no payment ${ORDER} on record`, "fail");
  ctx.mark("payments", `no payment ${ORDER}`, "fail");
}

async function retry(ctx: RunContext): Promise<void> {
  await ctx.wait(PAUSE);
  await ctx.hop("c-client-pm", `POST /orders  ${seatList(SEATS)}, sent again`, { ms: HOP });
  const known = w.requests.get(REQUEST_KEY);
  if (known === undefined) {
    ctx.note("new request", "read");
    return;
  }
  ctx.note(`same request as order ${known}, same answer`, "read");
  await ctx.hop("c-client-pm", `201 Created, order ${known}`, { back: true, ms: HOP, tone: "ok" });
  const charges = [...w.provider.charges.keys()].length;
  ctx.mark("client", `201, order ${known}, ${charges} charge`, "ok");
}

export const one: Flow = {
  reset(scenario) {
    w = new World(modes[scenario]);
  },
  async run(ctx, scenario) {
    await purchase(ctx);
    if (scenario === "twice") await retry(ctx);
  },
  marks,
};
