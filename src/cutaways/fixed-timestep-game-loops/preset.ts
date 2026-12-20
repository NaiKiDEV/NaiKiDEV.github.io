import type { Pattern, StepId, Variant } from "./loop.ts";

export interface LoopPreset {
  readonly variant: Variant;
  readonly pattern: Pattern;
  readonly at: number;
  readonly step?: StepId;
  readonly play?: boolean;
  readonly states?: boolean;
}
