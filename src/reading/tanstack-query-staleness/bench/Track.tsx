import type { QueryId } from "./queries";
import type { Mark, Sample } from "./recorder";
import { dataPhase, fetchPhase, pct, runs, span, watchPhase } from "./timeline";

interface TrackProps {
  readonly id: QueryId;
  readonly samples: readonly Sample[];
  readonly marks: readonly Mark[];
  readonly now: number;
  readonly start: number;
  readonly length: number;
  readonly grid: readonly number[];
}

const H = 36;
const GLOBAL = new Set(["focus", "blur", "online", "offline"]);

export function Track({ id, samples, marks, now, start, length, grid }: TrackProps) {
  const data = runs(samples, id, dataPhase, now);
  const fetches = runs(samples, id, fetchPhase, now);
  const watch = runs(samples, id, watchPhase, now);
  const own = marks.filter((m) => m.query === id && m.kind !== "fetch");
  const global = marks.filter((m) => GLOBAL.has(m.kind));
  const at = (t: number) => {
    const p = pct(t, start, length);
    return p === null ? null : `${p}%`;
  };
  const nowX = at(now) ?? "100%";

  return (
    <svg className="tq-track" width="100%" height={H} aria-hidden="true">
      {grid.map((t) => {
        const x = at(t);
        return x && <line key={`g${t}`} className="tq-grid" x1={x} x2={x} y1={0} y2={H} />;
      })}
      {global.map((m) => {
        const x = at(m.t);
        return x && <line key={`e${m.t}${m.kind}`} className="tq-global" data-kind={m.kind} x1={x} x2={x} y1={0} y2={H} />;
      })}
      {fetches.map((r) => {
        const s = span(r.from, r.to, start, length);
        return s && <rect key={`f${r.from}`} className="tq-fetch" data-v={r.value} x={s.x} width={s.width} y={0} height={4} />;
      })}
      {data.map((r) => {
        const s = span(r.from, r.to, start, length);
        return s && <rect key={`d${r.from}`} className="tq-data" data-v={r.value} x={s.x} width={s.width} y={7} height={13} />;
      })}
      {watch.map((r) => {
        const s = span(r.from, r.to, start, length);
        if (!s) return null;
        if (r.value === 0) return <rect key={`w${r.from}`} className="tq-watch is-idle" x={s.x} width={s.width} y={24} height={8} />;
        return (
          <g key={`w${r.from}`} className="tq-watch">
            <rect x={s.x} width={s.width} y={r.value === 1 ? 27 : 25} height={1.5} />
            {r.value > 1 && <rect x={s.x} width={s.width} y={29} height={1.5} />}
          </g>
        );
      })}
      {own.map((m) => {
        const x = at(m.t);
        if (!x) return null;
        return (
          <g key={`m${m.t}${m.kind}`} className="tq-mark" data-kind={m.kind}>
            <line x1={x} x2={x} y1={m.kind === "removed" ? 0 : 2} y2={m.kind === "removed" ? H : 21} />
            {m.kind === "invalidate" && <circle cx={x} cy={2.5} r={2.5} />}
            {m.kind === "removed" && (
              <text x={x} dx={4} y={31}>
                ×
              </text>
            )}
          </g>
        );
      })}
      <line className="tq-now" x1={nowX} x2={nowX} y1={0} y2={H} />
    </svg>
  );
}
