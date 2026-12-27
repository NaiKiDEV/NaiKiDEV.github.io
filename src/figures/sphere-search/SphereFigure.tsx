import { useMemo } from "react";
import { Bench } from "../kit/bench";
import { useFigureState } from "../kit/flags";
import { FlatMap } from "./FlatMap.tsx";
import { Sieve } from "./Sieve.tsx";
import { globeSpec, type GlobeProps } from "./globe.ts";
import { PLACES } from "./places.ts";
import { CHECKED, runSearch, type SearchRun } from "./run.ts";
import { EARTH_RADIUS_KM, haversineKm, type LatLon, type Place } from "./search.ts";
import { FIGURE, MISTAKES, setOrigin, setRadius, useSearchState } from "./state.ts";
import "../figures.css";
import "./sphere.css";

const MIN_KM = 100;
const MAX_KM = 5000;
const STEP_KM = 50;

interface SphereFigureProps {
  compact?: boolean;
}

const km = (n: number): string => `${Math.round(n).toLocaleString("en-US")} km`;

function nearest(origin: LatLon): Place {
  let best = PLACES[0];
  let bestKm = Infinity;
  for (const p of PLACES) {
    const d = haversineKm(origin, p);
    if (d < bestKm) {
      best = p;
      bestKm = d;
    }
  }
  return best;
}

function degrees(value: number): string {
  return Number.isFinite(value) ? `${value.toFixed(1)}°` : "NaN";
}

type Tone = "in" | "checked" | "missed" | "extra";

function Mark({ tone }: { tone: Tone }) {
  return (
    <svg className={`sphere-mark is-${tone}`} viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
      {tone === "in" && <circle cx="5" cy="5" r="3" />}
      {tone === "checked" && <path d="M1.8 1.8l6.4 6.4M8.2 1.8l-6.4 6.4" />}
      {tone === "missed" && <circle cx="5" cy="5" r="3.6" />}
      {tone === "extra" && <rect x="1.8" y="1.8" width="6.4" height="6.4" />}
    </svg>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: Tone }) {
  return (
    <div className={`sphere-stat is-${tone}${value > 0 ? "" : " is-zero"}`}>
      <dt>
        <Mark tone={tone} />
        {label}
      </dt>
      <dd>{value.toLocaleString("en-US")}</dd>
    </div>
  );
}

function Stats({ run }: { run: SearchRun }) {
  const dropped = run.states.reduce((sum, state) => sum + (state === CHECKED ? 1 : 0), 0);
  return (
    <dl className="sphere-stats">
      <Stat label="Returned" value={run.returned} tone="in" />
      <Stat label="Dropped" value={dropped} tone="checked" />
      <Stat label="Missed" value={run.missed} tone="missed" />
      <Stat label="Extra" value={run.extra} tone="extra" />
    </dl>
  );
}

export default function SphereFigure({ compact = false }: SphereFigureProps) {
  const { origin, radiusKm, view, jump } = useSearchState();
  const { flags, focus } = useFigureState(FIGURE);
  const mistake = MISTAKES.find((m) => flags[m]) ?? null;
  const run = useMemo(() => runSearch(PLACES, origin, radiusKm, mistake), [origin, radiusKm, mistake]);
  const place = useMemo(() => nearest(origin), [origin]);
  const props = useMemo<GlobeProps>(
    () => ({ origin, radiusKm, view, jump, run, mistake, focus, compact, onOrigin: setOrigin }),
    [origin, radiusKm, view, jump, run, mistake, focus, compact],
  );
  const wrongBox = mistake === "narrow-box" || mistake === "no-wrap" || mistake === "pole";

  return (
    <figure className={compact ? "fig bench sphere is-compact" : "fig bench sphere"}>
      <Bench
        spec={globeSpec}
        props={props}
        label={`Globe with places within ${km(radiusKm)} of ${place.name}`}
        fallback={<FlatMap origin={origin} radiusKm={radiusKm} run={run} wrongBox={wrongBox} />}
      />
      <div className="sphere-panel">
        <div className="sphere-row">
          <p className="sphere-origin">
            <span className="sphere-pin" aria-hidden="true" />
            <span className="sphere-name">{place.name}</span>
          </p>
          <p className={mistake === "narrow-box" || mistake === "pole" ? "sphere-box is-wrong" : "sphere-box"}>
            <span>lat ±{degrees(((radiusKm / EARTH_RADIUS_KM) * 180) / Math.PI)}</span>
            <span className="sphere-lon">lon ±{degrees(run.box.dLon)}</span>
          </p>
          {compact && <p className="sphere-km">{km(radiusKm)}</p>}
        </div>
        {!compact && (
          <label className="sphere-radius">
            <span>Radius</span>
            <input
              type="range"
              min={MIN_KM}
              max={MAX_KM}
              step={STEP_KM}
              value={radiusKm}
              onChange={(e) => setRadius(Number(e.currentTarget.value))}
            />
            <output>{km(radiusKm)}</output>
          </label>
        )}
        <Sieve run={run} />
        <Stats run={run} />
      </div>
    </figure>
  );
}
