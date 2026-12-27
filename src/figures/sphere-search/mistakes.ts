import { EARTH_RADIUS_KM, boundingBox, type Box, type Hit, type LatLon } from "./search.ts";

const RAD = Math.PI / 180;
const KM_PER_DEGREE = (Math.PI * EARTH_RADIUS_KM) / 180;

export function naiveBox(origin: LatLon, radiusKm: number): Box {
  const box = boundingBox(origin, radiusKm);
  if (box.dLon === 180) return box;
  return { ...box, dLon: radiusKm / (KM_PER_DEGREE * Math.cos(origin.lat * RAD)) };
}

export function poleBlindBox(origin: LatLon, radiusKm: number): Box {
  const r = radiusKm / EARTH_RADIUS_KM;
  return {
    minLat: origin.lat - r / RAD,
    maxLat: origin.lat + r / RAD,
    dLon: Math.asin(Math.sin(r) / Math.cos(origin.lat * RAD)) / RAD,
  };
}

export function inBoxNoWrap(box: Box, origin: LatLon, p: LatLon): boolean {
  return p.lat >= box.minLat && p.lat <= box.maxLat && Math.abs(p.lon - origin.lon) <= box.dLon;
}

export function topByPopulation(hits: readonly Hit[], limit: number): Hit[] {
  return hits.toSorted((a, b) => b.place.population - a.place.population).slice(0, limit);
}
