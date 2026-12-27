import type { BlueprintRuntime, RunContext } from "../kit/types";
import type { Flow } from "./common";
import { HOLD_MINUTES, SeatId, clock } from "./domain";
import { big } from "./big";
import { pragmatic } from "./pragmatic";
import { script } from "./script";
import { small } from "./small";
import { view } from "./view";

const flows: Readonly<Record<string, Flow>> = { script, big, small, pragmatic };
const HISTORY = ["buyer-a", "buyer-b", "db", "performance", "order", "add", "index", "job"];

const seats = (...ids: string[]): SeatId[] => ids.map(SeatId.parse);
const marksOf = (flow: Flow): Record<string, string> => ({ ...flow.marks(), job: clock(flow.room().minute) });

function start(ctx: RunContext): Flow {
  const flow = flows[ctx.variant];
  if (!flow) throw new Error(`No flow for ${ctx.variant}`);
  flow.reset();
  const marks = marksOf(flow);
  for (const id of HISTORY) ctx.mark(id, marks[id] ?? "");
  return flow;
}

async function twoBuyers(ctx: RunContext, a: SeatId[], b: SeatId[]): Promise<void> {
  const flow = start(ctx);
  await Promise.all([flow.buy(ctx, "buyer-a", a), ctx.wait(flow.lag).then(() => flow.buy(ctx, "buyer-b", b))]);
}

async function sixThenSeven(ctx: RunContext): Promise<void> {
  const flow = start(ctx);
  const order = await flow.buy(ctx, "buyer-a", seats("C1", "C2", "C3", "C4", "C5", "C6"));
  if (order === null) return;
  await ctx.wait(300);
  await flow.addSeat(ctx, "buyer-a", order, SeatId.parse("C7"));
}

async function unpaid(outer: RunContext): Promise<void> {
  const ctx: RunContext = { ...outer, hop: (arrow, label, options = {}) => outer.hop(arrow, label, { tone: "write", ...options }) };
  const flow = start(ctx);
  const order = await flow.buy(ctx, "buyer-a", seats("B7", "B8"));
  if (order === null) return;
  await ctx.wait(500);
  flow.advance(HOLD_MINUTES);
  ctx.mark("job", clock(flow.room().minute), "event");
  await ctx.wait(500);
  await flow.expire(ctx);
}

export const runtime: BlueprintRuntime = {
  scenarios: {
    same: (ctx) => twoBuyers(ctx, seats("B7"), seats("B7")),
    pair: (ctx) => twoBuyers(ctx, seats("B7"), seats("B8")),
    six: sixThenSeven,
    expire: unpaid,
  },
  marks: (variant) => (flows[variant] ? marksOf(flows[variant]) : {}),
  view: (variant) => (flows[variant] ? view(variant, flows[variant]) : {}),
};
