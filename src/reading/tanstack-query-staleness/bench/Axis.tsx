import type { Mark } from "./recorder";
import { anchor, pct, spaced } from "./timeline";

interface AxisProps {
  readonly t0: number;
  readonly now: number;
  readonly start: number;
  readonly length: number;
  readonly grid: readonly number[];
  readonly marks: readonly Mark[];
}

const CAUSES = ["focus", "online"];
const LOSSES = ["blur", "offline"];

export function Axis({ t0, now, start, length, grid, marks }: AxisProps) {
  const nowP = pct(now, start, length) ?? 100;
  const ticks = grid
    .map((t) => ({ t, p: pct(t, start, length) }))
    .filter((g): g is { t: number; p: number } => g.p !== null && nowP - g.p >= 9);
  const latest = [...marks].reverse();
  const events = spaced(
    [...latest.filter((m) => CAUSES.includes(m.kind)), ...latest.filter((m) => LOSSES.includes(m.kind))].flatMap((m) => {
      const p = pct(m.t, start, length);
      return p === null ? [] : [{ mark: m, p }];
    }),
    (e) => e.p,
    9,
  );
  return (
    <svg className="tq-axis" width="100%" height={30} aria-hidden="true" data-floating>
      {ticks.map(({ t, p }) => (
        <text key={t} className="tq-tick" x={`${p}%`} y={10} textAnchor={anchor(p)}>
          {Math.round((t - t0) / 1000)} s
        </text>
      ))}
      <text className="tq-tick is-now" x={`${nowP}%`} y={10} textAnchor={anchor(nowP)}>
        {((now - t0) / 1000).toFixed(1)} s
      </text>
      {events.map(({ mark, p }) => (
        <text key={`${mark.t}${mark.kind}`} className="tq-event" data-kind={mark.kind} x={`${p}%`} y={25} textAnchor={anchor(p)}>
          {mark.kind}
        </text>
      ))}
    </svg>
  );
}
