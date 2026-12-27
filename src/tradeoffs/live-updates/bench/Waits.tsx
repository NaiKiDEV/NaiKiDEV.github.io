import type { Run, OptionId } from "../model/run.ts";

const LOW_MS = 30;
const HIGH_MS = 220_000;
const VIEW = 1000;
const H = 24;

export const WAIT_TICKS = [
  { ms: 100, label: "0.1 s" },
  { ms: 1_000, label: "1 s" },
  { ms: 10_000, label: "10 s" },
  { ms: 100_000, label: "100 s" },
] as const;

export const waitShare = (ms: number): number =>
  Math.max(0, Math.min(1, Math.log(Math.max(ms, LOW_MS) / LOW_MS) / Math.log(HIGH_MS / LOW_MS)));

interface WaitsProps {
  readonly run: Run | null;
  readonly id: OptionId;
  readonly t: number;
  readonly median: number | null;
}

export function Waits({ run, id, t, median }: WaitsProps) {
  const landed = run
    ? run.plan.changes.flatMap(({ at, change }) => {
        const got = run.traces[id].delivered[change.id];
        return got !== null && got <= t ? [got - at] : [];
      })
    : [];
  const ticks = landed.map((ms) => `M${(waitShare(ms) * VIEW).toFixed(1)} 4V${H - 5}`).join("");
  return (
    <svg className="lu-waits" width="100%" height={H} aria-hidden="true">
      <line className="lu-waits-base" x1="0" x2="100%" y1={H - 4.5} y2={H - 4.5} />
      {WAIT_TICKS.map(({ ms }) => (
        <line key={ms} className="lu-waits-grid" x1={`${waitShare(ms) * 100}%`} x2={`${waitShare(ms) * 100}%`} y1={2} y2={H - 1} />
      ))}
      <svg viewBox={`0 0 ${VIEW} ${H}`} width="100%" height={H} preserveAspectRatio="none" data-floating>
        <path className="lu-waits-ticks" d={ticks} vectorEffect="non-scaling-stroke" style={{ strokeOpacity: landed.length > 150 ? 0.35 : 0.75 }} />
      </svg>
      {median !== null && <line className="lu-waits-median" x1={`${waitShare(median) * 100}%`} x2={`${waitShare(median) * 100}%`} y1={1} y2={H - 2} />}
    </svg>
  );
}
