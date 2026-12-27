import { PLACES } from "./places.ts";
import { CHECKED, EXTRA, MISSED, OUTSIDE, RETURNED, type SearchRun } from "./run.ts";
import { EARTH_RADIUS_KM, type LatLon } from "./search.ts";

const RAD = Math.PI / 180;
const W = 400;
const H = 300;
const MARGIN = 1.3;

interface FlatMapProps {
  origin: LatLon;
  radiusKm: number;
  run: SearchRun;
  wrongBox: boolean;
}

const DOT: Record<number, { r: number; className: string }> = {
  [OUTSIDE]: { r: 0.9, className: "flat-out" },
  [CHECKED]: { r: 1.8, className: "flat-checked" },
  [RETURNED]: { r: 1.5, className: "flat-in" },
  [MISSED]: { r: 3.4, className: "flat-missed" },
  [EXTRA]: { r: 2.4, className: "flat-extra" },
};

function Place({ x, y, state }: { x: number; y: number; state: number }) {
  const { r, className } = DOT[state];
  if (state === CHECKED) return <path d={`M${(x - r).toFixed(1)} ${(y - r).toFixed(1)}l${2 * r} ${2 * r}m0 ${-2 * r}l${-2 * r} ${2 * r}`} className={className} />;
  if (state === EXTRA) return <rect x={(x - r).toFixed(1)} y={(y - r).toFixed(1)} width={2 * r} height={2 * r} className={className} />;
  return <circle cx={x.toFixed(1)} cy={y.toFixed(1)} r={r} className={className} />;
}

function signedGap(lon: number, from: number): number {
  return ((((lon - from) % 360) + 540) % 360) - 180;
}

function destination(origin: LatLon, r: number, bearing: number): LatLon {
  const a = origin.lat * RAD;
  const lat = Math.asin(Math.sin(a) * Math.cos(r) + Math.cos(a) * Math.sin(r) * Math.cos(bearing));
  const lon = origin.lon * RAD + Math.atan2(Math.sin(bearing) * Math.sin(r) * Math.cos(a), Math.cos(r) - Math.sin(a) * Math.sin(lat));
  return { lat: lat / RAD, lon: lon / RAD };
}

export function FlatMap({ origin, radiusKm, run, wrongBox }: FlatMapProps) {
  const r = Math.min(radiusKm / EARTH_RADIUS_KM, Math.PI / 2);
  const dLat = r / RAD;
  const squeeze = Math.max(Math.cos(origin.lat * RAD), 0.3);
  const halfLat = Math.min(90, dLat * MARGIN + 2);
  const halfLon = Math.min(180, Number.isFinite(run.box.dLon) ? Math.max(run.box.dLon, dLat) * MARGIN + 2 : 180);
  const scale = Math.min(W / 2 / (halfLon * squeeze), H / 2 / halfLat);
  const x = (lon: number): number => W / 2 + signedGap(lon, origin.lon) * squeeze * scale;
  const xGap = (gap: number): number => W / 2 + gap * squeeze * scale;
  const y = (lat: number): number => H / 2 - (lat - origin.lat) * scale;

  const ring = Array.from({ length: 97 }, (_, i) => destination(origin, r, (i / 96) * Math.PI * 2))
    .map((p) => `${x(p.lon).toFixed(1)},${y(p.lat).toFixed(1)}`)
    .join(" ");

  const box = run.box;
  const boxShown = Number.isFinite(box.dLon);
  const west = run.wraps ? -box.dLon : Math.max(-box.dLon, -180 - origin.lon);
  const east = run.wraps ? box.dLon : Math.min(box.dLon, 180 - origin.lon);
  const top = y(Math.min(box.maxLat, 90));
  const bottom = y(Math.max(box.minLat, -90));

  return (
    <svg className="flat" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" role="img" aria-label="Map of places, search circle and box">
      {PLACES.map((p, i) => {
        const px = x(p.lon);
        const py = y(p.lat);
        if (px < -4 || px > W + 4 || py < -4 || py > H + 4) return null;
        return <Place key={i} x={px} y={py} state={run.states[i]} />;
      })}
      <polyline points={ring} className="flat-cap" />
      {boxShown && (
        <rect
          x={xGap(west)}
          y={top}
          width={Math.max(0, xGap(east) - xGap(west))}
          height={Math.max(0, bottom - top)}
          className={wrongBox ? "flat-box is-wrong" : "flat-box"}
        />
      )}
      <circle cx={W / 2} cy={H / 2} r={3.2} className="flat-origin" />
    </svg>
  );
}
