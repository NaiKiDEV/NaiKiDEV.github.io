import type { BlueprintRuntime, RunContext } from "../kit/types";
import { HOLD_MINUTES, SeatId, clock } from "./domain";
import type { Flow } from "./common";
import { script } from "./script";
import { big } from "./big";
import { small } from "./small";
import { pragmatic } from "./pragmatic";

const flows: Readonly<Record<string, Flow>> = { script, big, small, pragmatic };

const MARKED = ["buyer-a", "buyer-b", "db", "performance", "hold", "order"];

const seats = (...ids: string[]): SeatId[] => ids.map(SeatId.parse);


function writes(ctx: RunContext): RunContext {
  return {
    variant: ctx.variant,
    signal: ctx.signal,
    hop: (arrow, label, options = {}) => ctx.hop(arrow, label, { tone: "write", ...options }),
    note: (text, tone) => ctx.note(text, tone),
    mark: (piece, text, tone) => ctx.mark(piece, text, tone),
    wait: (ms) => ctx.wait(ms),
  };
}


function start(ctx: RunContext): Flow {
  const flow = flows[ctx.variant];
  if (!flow) throw new Error(`No flow for ${ctx.variant}`);
  flow.reset();
  const marks = flow.marks();
  for (const id of MARKED) ctx.mark(id, marks[id] ?? "");
  return flow;
}

async function sameSeat(ctx: RunContext): Promise<void> {
  const flow = start(ctx);
  await Promise.all([
    flow.buy(ctx, "buyer-a", seats("B7")),
    ctx.wait(60).then(() => flow.buy(ctx, "buyer-b", seats("B7"))),
  ]);
}

async function twoSeats(ctx: RunContext): Promise<void> {
  const flow = start(ctx);
  await Promise.all([
    flow.buy(ctx, "buyer-a", seats("B7")),
    ctx.wait(60).then(() => flow.buy(ctx, "buyer-b", seats("B8"))),
  ]);
}

async function sixThenSeven(ctx: RunContext): Promise<void> {
  const flow = start(ctx);
  const order = await flow.buy(ctx, "buyer-a", seats("C1", "C2", "C3", "C4", "C5", "C6"));
  if (order === null) return;
  await ctx.wait(250);
  await flow.addSeat(ctx, "buyer-a", order, SeatId.parse("C7"));
}

async function unpaid(outer: RunContext): Promise<void> {
  const ctx = writes(outer);
  const flow = start(ctx);
  const order = await flow.buy(ctx, "buyer-a", seats("B7", "B8"));
  if (order === null) return;
  await ctx.wait(250);
  flow.advance(HOLD_MINUTES);
  ctx.note(`${clock(flow.now())}, order ${order} still unpaid`, "read");
  await ctx.wait(250);
  await flow.expire(ctx);
}

export const runtime: BlueprintRuntime = {
  scenarios: { same: sameSeat, pair: twoSeats, six: sixThenSeven, expire: unpaid },
  reset: () => Object.values(flows).forEach((f) => f.reset()),
  marks: (variant) => flows[variant]?.marks() ?? {},
};
