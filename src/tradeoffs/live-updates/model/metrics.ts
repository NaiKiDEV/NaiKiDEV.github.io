import { RUN_MS } from "./constants.ts";
import { DROPS, type Bytes, type Trace } from "./log.ts";
import type { Plan } from "./plan.ts";

export interface Metrics {
  readonly median: number | null;
  readonly worst: number | null;
  readonly requests: number;
  readonly held: number;
  readonly bytes: number;
  readonly dropped: number;
  readonly missed: number;
}

function bytesAt(log: readonly Bytes[], t: number): number {
  let low = 0;
  let high = log.length - 1;
  let found = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (log[mid].at <= t) {
      found = log[mid].total;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return found;
}

function heldShare(trace: Trace, t: number): number {
  if (t <= 0) return 0;
  const spans = trace.wires
    .filter((wire) => wire.start < t)
    .map((wire) => [wire.start, Math.min(wire.end ?? RUN_MS, t)] as const)
    .toSorted((a, b) => a[0] - b[0]);
  let covered = 0;
  let reach = 0;
  for (const [start, end] of spans) {
    const from = Math.max(start, reach);
    if (end > from) covered += end - from;
    reach = Math.max(reach, end);
  }
  return covered / t;
}

export function metricsAt(trace: Trace, plan: Plan, t: number): Metrics {
  const delays: number[] = [];
  let missed = 0;
  for (const { at, change } of plan.changes) {
    if (at > t) break;
    const delivered = trace.delivered[change.id];
    if (delivered === null) missed += 1;
    else if (delivered <= t) delays.push(delivered - at);
  }
  const sorted = delays.toSorted((a, b) => a - b);
  return {
    median: sorted.length > 0 ? sorted[Math.floor((sorted.length - 1) / 2)] : null,
    worst: sorted.length > 0 ? sorted[sorted.length - 1] : null,
    requests: trace.wires.filter((wire) => wire.start <= t).length,
    held: heldShare(trace, t),
    bytes: bytesAt(trace.bytes, t),
    dropped: trace.wires.filter((wire) => wire.end !== null && wire.end <= t && wire.outcome !== null && DROPS.includes(wire.outcome)).length,
    missed,
  };
}
