import type { BlueprintRuntime, RunContext } from "../kit/types";
import { paint, type Flow, type Scenario } from "./common";
import { one } from "./one";
import { choreo } from "./choreo";
import { managed } from "./managed";

const flows: Readonly<Record<string, Flow>> = { one, choreo, pm: managed };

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

function scenario(id: Scenario) {
  return async (outer: RunContext): Promise<void> => {
    const ctx = writes(outer);
    const flow = flows[ctx.variant];
    if (!flow) throw new Error(`No flow for ${ctx.variant}`);
    flow.reset(id);
    paint(ctx, flow.marks());
    await flow.run(ctx, id);
  };
}

export const runtime: BlueprintRuntime = {
  scenarios: {
    order: scenario("order"),
    declined: scenario("declined"),
    timeout: scenario("timeout"),
    twice: scenario("twice"),
  },
  marks: (variant) => flows[variant]?.marks() ?? {},
};
