import { crossingsOf, type Age, type Track } from "./track";

const FETCH_H = 12;
const COLUMNS = 120;
const LABEL_GAP = 4;

export interface LimitLabel {
  readonly ms: number | null;
  readonly text: string;
}

interface PlotProps {
  readonly track: Track;
  readonly start: number;
  readonly length: number;
  readonly now: number;
  readonly height: number;
  readonly ageMax: number;
  readonly limits: readonly LimitLabel[];
  readonly plain?: boolean;
  readonly named?: "start" | "end";
}

export function Plot({ track, start, length, now, height, ageMax, limits, plain = false, named = "end" }: PlotProps) {
  const x = (t: number) => t - start;
  const y = (age: number) => height - (age / ageMax) * height;
  const pc = (t: number) => `${((t - start) / length) * 100}%`;
  const seen = (t: number) => t >= start && t <= start + length;
  const step = Math.max(50, Math.round(length / COLUMNS / 10) * 10);
  const last = track.ages[track.ages.length - 1];
  const live = last && last.to >= now ? last : undefined;
  const due = track.gc.find((g) => g.to >= now)?.due ?? Infinity;
  const turned = (t: number) => plain || track.ages.some((age) => !age.stale && Math.abs(age.to - t) < 2);
  const crossings = crossingsOf(track, now).filter((c) => seen(c.t) && (c.reached ? turned(c.t) : live && !live.stale && c.t <= due));
  const ahead = live && !live.stale ? crossings.find((c) => !c.reached) : undefined;
  const lands = track.ages.filter((age, i) => track.ages[i - 1]?.landed !== age.landed && seen(age.landed));

  const area = ({ from, to, landed }: Age) => `M${x(from)} ${height}V${y(from - landed)}L${x(to)} ${y(to - landed)}V${height}Z`;
  const slope = ({ from, to, landed }: Age) => `M${x(from)} ${y(from - landed)}L${x(to)} ${y(to - landed)}`;
  const bars = ({ from, to, landed }: Age) => {
    const first = Math.ceil(Math.max(from, start) / step);
    const count = Math.max(0, Math.floor(to / step) - first + 1);
    return Array.from({ length: count }, (_, i) => (first + i) * step)
      .map((t) => `M${x(t)} ${height}V${y(t - landed)}`)
      .join("");
  };
  const drop = (age: Age) => {
    const before = track.ages[track.ages.indexOf(age) - 1];
    return before && before.to >= age.landed - 1 ? `M${x(age.landed)} ${y(age.landed - before.landed)}V${height}` : "";
  };

  return (
    <svg className="rp-plot" width="100%" height={height + FETCH_H} aria-hidden="true" data-floating>
      <svg viewBox={`0 0 ${length} ${height + FETCH_H}`} width="100%" height={height + FETCH_H} preserveAspectRatio="none">
        <svg x="0" y="0" width={length} height={height} viewBox={`0 0 ${length} ${height}`} preserveAspectRatio="none">
          {track.ages.map((age) => (
            <g key={`${age.landed}:${age.from}`} className={plain ? "rp-age" : age.stale ? "rp-age is-stale" : "rp-age is-fresh"}>
              <path className="rp-area" d={area(age)} />
              {!plain && age.stale && <path className="rp-bars" d={bars(age)} />}
              <path className="rp-slope" d={slope(age)} />
            </g>
          ))}
          {ahead && live && <path className="rp-ahead" d={`M${x(now)} ${y(now - live.landed)}L${x(ahead.t)} ${y(ahead.ms)}`} />}
          {lands.map((age) => (
            <path key={age.landed} className="rp-drop" d={drop(age)} />
          ))}
        </svg>
        {track.limits.map(
          ({ from, to, ms }) =>
            ms !== null && ms <= ageMax && <path key={`${from}:${ms}`} className="rp-limit" d={`M${x(from)} ${y(ms) - 0.5}H${to >= now ? length : x(to)}`} />,
        )}
        <path className="rp-base" d={`M0 ${height + 0.5}H${length}`} />
        {track.fetches.map(({ from, to, paused }) => (
          <rect key={from} className={paused ? "rp-fetch is-paused" : "rp-fetch"} x={x(from)} width={Math.max(0, to - from)} y={height + 4} height={5} />
        ))}
      </svg>
      {crossings.map((c) => (
        <circle key={c.t} className={c.reached ? "rp-cross is-reached" : "rp-cross"} cx={pc(c.t)} cy={y(c.ms)} r={3.5} />
      ))}
      {live && y(now - live.landed) > 0 && <circle className={live.stale && !plain ? "rp-head is-stale" : "rp-head"} cx={pc(now)} cy={y(now - live.landed)} r={2.5} />}
      {lands.map((age) => (
        <text key={age.landed} className="rp-version" x={pc(age.landed)} dx={LABEL_GAP} y={height + 11}>
          v{age.version}
        </text>
      ))}
      {limits.map(({ ms, text }) => (
        <text key={text} className="rp-limit-name" x={named === "end" ? "100%" : 0} dx={named === "end" ? -1 : 5} y={ms === null ? 11 : y(ms) < 16 ? y(ms) + 13 : y(ms) - 5} textAnchor={named}>
          {text}
        </text>
      ))}
    </svg>
  );
}
