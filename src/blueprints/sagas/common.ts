import type { RunContext } from "../kit/types";
import { AMOUNT, ORDER } from "./model";
import type { SagaWorld, Scenario } from "./world";

export const HOP = 420;
export const QUICK = 320;
export const PAUSE = 520;
export const LOST = 900;

export interface Flow<W extends SagaWorld> {
  start(scenario: Scenario): W;
  run(ctx: RunContext, w: W, scenario: Scenario): Promise<void>;
}

export function markProvider(ctx: RunContext, w: SagaWorld): void {
  const charge = w.provider.charges.get(ORDER);
  if (charge === "captured") ctx.mark("provider", `${AMOUNT} charged`, "write");
  if (charge === "declined") ctx.mark("provider", "card declined", "fail");
  if (charge === "refunded") ctx.mark("provider", "charge refunded", "read");
}
