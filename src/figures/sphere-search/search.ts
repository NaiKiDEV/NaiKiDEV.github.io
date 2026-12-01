export interface LatLon {
  lat: number;
  lon: number;
}

export interface Place extends LatLon {
  name: string;
  population: number;
}

export interface Hit {
  place: Place;
  distanceKm: number;
}

export interface Box {
  minLat: number;
  maxLat: number;
  dLon: number;
}

export const EARTH_RADIUS_KM = 6371;
const RAD = Math.PI / 180;

export function haversineKm(a: LatLon, b: LatLon): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function boundingBox(origin: LatLon, radiusKm: number): Box {
  const r = radiusKm / EARTH_RADIUS_KM;
  const minLat = origin.lat - r / RAD;
  const maxLat = origin.lat + r / RAD;

  if (maxLat >= 90 || minLat <= -90) {
    return { minLat: Math.max(minLat, -90), maxLat: Math.min(maxLat, 90), dLon: 180 };
  }

  const dLon = Math.asin(Math.sin(r) / Math.cos(origin.lat * RAD)) / RAD;
  return { minLat, maxLat, dLon };
}

export function lonGap(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

export function inBox(box: Box, origin: LatLon, p: LatLon): boolean {
  return p.lat >= box.minLat && p.lat <= box.maxLat && lonGap(p.lon, origin.lon) <= box.dLon;
}

export function placesWithin(places: readonly Place[], origin: LatLon, radiusKm: number): Hit[] {
  const box = boundingBox(origin, radiusKm);
  const hits: Hit[] = [];
  for (const place of places) {
    if (!inBox(box, origin, place)) continue;
    const distanceKm = haversineKm(origin, place);
    if (distanceKm <= radiusKm) hits.push({ place, distanceKm });
  }
  return hits;
}

export function bearingDeg(from: LatLon, to: LatLon): number {
  const a = from.lat * RAD;
  const b = to.lat * RAD;
  const dLon = (to.lon - from.lon) * RAD;
  const y = Math.sin(dLon) * Math.cos(b);
  const x = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dLon);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

export function spreadPick(hits: readonly Hit[], origin: LatLon, radiusKm: number, limit: number): Hit[] {
  const cells = new Map<string, Hit[]>();
  for (const hit of hits) {
    const sector = Math.floor(bearingDeg(origin, hit.place) / 45);
    const ring = Math.min(2, Math.floor((hit.distanceKm / radiusKm) ** 2 * 3));
    const key = `${sector}:${ring}`;
    const cell = cells.get(key);
    if (cell) cell.push(hit);
    else cells.set(key, [hit]);
  }

  const queues = [...cells.values()]
    .map((cell) => cell.toSorted((a, b) => b.place.population - a.place.population))
    .toSorted((a, b) => b[0].place.population - a[0].place.population);

  const picked: Hit[] = [];
  for (let round = 0; picked.length < limit; round++) {
    const next = queues.filter((queue) => round < queue.length).map((queue) => queue[round]);
    if (next.length === 0) break;
    picked.push(...next.slice(0, limit - picked.length));
  }
  return picked;
}

export function snapOrigin(origin: LatLon, step = 0.01): LatLon {
  return {
    lat: Math.round(origin.lat / step) * step,
    lon: Math.round(origin.lon / step) * step,
  };
}
