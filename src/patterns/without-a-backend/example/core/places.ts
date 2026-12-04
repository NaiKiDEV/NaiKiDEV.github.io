export interface LatLon {
  readonly lat: number;
  readonly lon: number;
}

export interface Place extends LatLon {
  readonly id: string;
  readonly name: string;
}

export interface Candidate {
  readonly place: Place;
  readonly distanceKm: number;
}

const EARTH_RADIUS_KM = 6371;

export const PLACES: readonly Place[] = [
  { id: "vilnius", name: "Vilnius", lat: 54.687, lon: 25.28 },
  { id: "kaunas", name: "Kaunas", lat: 54.898, lon: 23.904 },
  { id: "klaipeda", name: "Klaipėda", lat: 55.703, lon: 21.144 },
  { id: "riga", name: "Rīga", lat: 56.949, lon: 24.105 },
  { id: "trakai", name: "Trakai", lat: 54.638, lon: 24.934 },
  { id: "moletai", name: "Molėtai", lat: 55.233, lon: 25.418 },
  { id: "birstonas", name: "Birštonas", lat: 54.606, lon: 24.032 },
  { id: "alytus", name: "Alytus", lat: 54.396, lon: 24.046 },
  { id: "ignalina", name: "Ignalina", lat: 55.34, lon: 26.161 },
  { id: "anyksciai", name: "Anykščiai", lat: 55.526, lon: 25.103 },
  { id: "kedainiai", name: "Kėdainiai", lat: 55.288, lon: 23.974 },
  { id: "druskininkai", name: "Druskininkai", lat: 54.017, lon: 23.97 },
  { id: "palanga", name: "Palanga", lat: 55.918, lon: 21.068 },
  { id: "nida", name: "Nida", lat: 55.304, lon: 21.006 },
  { id: "silute", name: "Šilutė", lat: 55.349, lon: 21.483 },
  { id: "rusne", name: "Rusnė", lat: 55.298, lon: 21.373 },
  { id: "plunge", name: "Plungė", lat: 55.912, lon: 21.844 },
  { id: "jurmala", name: "Jūrmala", lat: 56.968, lon: 23.77 },
  { id: "jelgava", name: "Jelgava", lat: 56.652, lon: 23.721 },
  { id: "sigulda", name: "Sigulda", lat: 57.154, lon: 24.853 },
  { id: "bauska", name: "Bauska", lat: 56.408, lon: 24.193 },
  { id: "cesis", name: "Cēsis", lat: 57.312, lon: 25.274 },
];

export const HOMES: readonly Place[] = PLACES.slice(0, 4);

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function distanceKm(a: LatLon, b: LatLon): number {
  const dLat = radians(b.lat - a.lat);
  const dLon = radians(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

export function candidatesAround(home: Place, places: readonly Place[], radiusKm: number): Candidate[] {
  return places
    .filter((place) => place.id !== home.id)
    .map((place) => ({ place, distanceKm: Math.round(distanceKm(home, place)) }))
    .filter((candidate) => candidate.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}
