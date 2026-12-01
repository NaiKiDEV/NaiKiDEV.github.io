import { useMemo } from "react";
import { Bench } from "../kit/bench";
import { useFigureState } from "../kit/flags";
import { FlatMap } from "./FlatMap";
import { globeSpec, type GlobeProps } from "./globe";
import { PLACES } from "./places";
import { runSearch, type SearchRun } from "./run";
import { EARTH_RADIUS_KM, haversineKm, type LatLon, type Place } from "./search";
import { FIGURE, MISTAKES, setOrigin, setRadius, useSearchState } from "./state";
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

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className={`sphere-stat is-${tone}${value > 0 ? "" : " is-zero"}`}>
      <dt>
        <span className="sphere-swatch" aria-hidden="true" />
        {label}
      </dt>
      <dd>{value.toLocaleString("en-US")}</dd>
    </div>
  );
}

function Stats({ run, compact }: { run: SearchRun; compact: boolean }) {
  return (
    <dl className="sphere-stats">
      <Stat label="Returned" value={run.returned} tone="in" />
      {!compact && <Stat label="Checked" value={run.checked} tone="checked" />}
      <Stat label="Missed" value={run.missed} tone="missed" />
      {(!compact || run.extra > 0) && <Stat label="Extra" value={run.extra} tone="extra" />}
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
            {place.name}
          </p>
          <p className={wrongBox ? "sphere-box is-wrong" : "sphere-box"}>
            {!compact && <span>lat ±{degrees(((radiusKm / EARTH_RADIUS_KM) * 180) / Math.PI)}</span>}
            <span>lon ±{degrees(run.box.dLon)}</span>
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
        <Stats run={run} compact={compact} />
      </div>
    </figure>
  );
}
