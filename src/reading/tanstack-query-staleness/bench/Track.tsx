import { Plot } from "../ramp/Plot";
import { Band, Name, Wedge } from "../ramp/Strip";
import { joined, trackOf } from "../ramp/track";
import { duration } from "./decide";
import type { QueryDef } from "./queries";
import type { Mark, Sample } from "./recorder";
import { anchor, pct } from "./timeline";

interface TrackProps {
  readonly def: QueryDef;
  readonly samples: readonly Sample[];
  readonly marks: readonly Mark[];
  readonly now: number;
  readonly start: number;
  readonly length: number;
  readonly grid: readonly number[];
}

const PLOT_H = 88;
const AGE_MAX = 16_000;
const GLOBAL = new Set(["focus", "blur", "online", "offline"]);

export function Track({ def, samples, marks, now, start, length, grid }: TrackProps) {
  const own = marks.filter((m) => m.query === def.id);
  const track = trackOf(
    samples.map((s) => ({ t: s.t, staleTime: s.staleTime, snap: s.snaps[def.id] })),
    def.parts,
    own.map((m) => m.t),
    now,
  );
  const limit = track.limits[track.limits.length - 1];
  const at = (t: number) => {
    const p = pct(t, start, length);
    return p === null ? null : `${p}%`;
  };
  const frame = { start, length };

  return (
    <div className="rp tq-track" aria-hidden="true">
      <svg className="rp-guides" width="100%" height="100%" data-floating>
        {grid.map((t) => {
          const x = at(t);
          return x && <line key={`g${t}`} className="rp-grid" x1={x} x2={x} y1="0" y2="100%" />;
        })}
        {marks.map((m) => {
          const x = GLOBAL.has(m.kind) && at(m.t);
          return x && <line key={`e${m.t}${m.kind}`} className="rp-global" data-kind={m.kind} x1={x} x2={x} y1="0" y2="100%" />;
        })}
        <line className="rp-now" x1={at(now) ?? "100%"} x2={at(now) ?? "100%"} y1="0" y2="100%" />
      </svg>
      <Plot
        track={track}
        {...frame}
        now={now}
        height={PLOT_H}
        ageMax={AGE_MAX}
        limits={limit && limit.to >= now ? [{ ms: limit.ms, text: `staleTime ${duration(limit.ms ?? Infinity)}` }] : []}
      />
      <div className="tq-watch">
        {def.parts.map((name) => {
          const mine = track.watching.filter((w) => w.name === name);
          return (
            <div key={name} className="rp-strip">
              {mine.map((w) => (
                <Band key={w.from} {...w} {...frame} tone={w.stale ? "accent" : "ok"} />
              ))}
              {joined(mine).map((m, i, all) =>
                m.to > start ? <Name key={m.from} from={m.from} to={all[i + 1]?.from ?? start + length} {...frame} text={name} /> : null,
              )}
            </div>
          );
        })}
        {track.gc.map((g) => (
          <Wedge key={g.from} {...g} {...frame} />
        ))}
      </div>
      <svg className="rp-guides" width="100%" height="100%" data-floating>
        {own.map((m) => {
          const x = at(m.t);
          if (!x || (m.kind !== "invalidate" && m.kind !== "removed")) return null;
          return (
            <g key={`${m.t}${m.kind}`} className="rp-mark" data-kind={m.kind}>
              <line x1={x} x2={x} y1={m.kind === "removed" ? PLOT_H : 13} y2={m.kind === "removed" ? "100%" : PLOT_H} />
              <text x={x} dx={m.kind === "removed" ? 5 : 0} y={m.kind === "removed" ? PLOT_H + 21 : 10} textAnchor={m.kind === "removed" ? "start" : anchor((pct(m.t, start, length) ?? 0) / 2)}>
                {m.kind}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
