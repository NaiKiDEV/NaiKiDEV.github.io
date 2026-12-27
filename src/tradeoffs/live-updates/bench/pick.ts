import { RUN_MS } from "../model/constants.ts";
import type { Trace } from "../model/log.ts";
import type { Plan, Rate } from "../model/plan.ts";
import type { Lane } from "./lane.ts";

const STEP_MS = 500;
const LEAD = 0.06;
const TAIL = 0.12;

export const SPAN_MS: Readonly<Record<Rate, number>> = { quiet: 40_000, steady: 12_000, busy: 3_000 };

export const spanFor = (rate: Rate, narrow: boolean): number => SPAN_MS[rate] / (narrow ? 2 : 1);

export function pickStart(trace: Trace, lane: Lane, plan: Plan, span: number): number {
  const landed = lane.falls.filter((f) => f.to === "client");
  let best = 0;
  let most = -1;
  for (let start = 0; start + span <= RUN_MS; start += STEP_MS) {
    const from = start + span * LEAD;
    const to = start + span * (1 - TAIL);
    const inside = (t: number | null) => t !== null && t >= from && t <= to;
    const kinds = new Set(trace.hops.filter((h) => inside(h.sent) && inside(h.got)).map((h) => `${h.note}:${h.status ?? ""}`));
    const arrivals = landed.filter((f) => inside(f.got));
    const flushed = arrivals.some((f) => f.from === "proxy");
    const crossed = lane.crosses.some((c) => inside(c.at));
    const batch = arrivals.reduce((n, f) => Math.max(n, f.ids.length), 0);
    const died = plan.outages.some((o) => inside(o.start));
    const score = kinds.size * 2 + Math.min(arrivals.length, 4) + Math.min(batch, 4) + (flushed ? 6 : 0) + (crossed ? 10 : 0) + (died ? 1 : 0);
    if (score > most) {
      most = score;
      best = start;
    }
  }
  return best;
}
