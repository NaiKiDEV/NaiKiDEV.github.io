import type { RunContext } from "../kit/types";

export const HOP = 230;
export const QUICK = 170;
export const PAUSE = 320;

export type Scenario = "order" | "declined" | "timeout" | "twice";

export interface Flow {
  reset(scenario: Scenario): void;
  run(ctx: RunContext, scenario: Scenario): Promise<void>;
  marks(): Record<string, string>;
}

export function paint(ctx: RunContext, marks: Record<string, string>): void {
  for (const [id, text] of Object.entries(marks)) ctx.mark(id, text);
}
