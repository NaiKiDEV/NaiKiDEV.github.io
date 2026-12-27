import data from "./places.json";
import type { Place } from "./search.ts";

interface PlaceColumns {
  names: string;
  lat: readonly number[];
  lon: readonly number[];
  pop: readonly number[];
}

function decode(columns: PlaceColumns): Place[] {
  const names = columns.names.split("|");
  return names.map((name, i) => ({
    name,
    lat: columns.lat[i] / 100,
    lon: columns.lon[i] / 100,
    population: columns.pop[i] * 1000,
  }));
}

export const PLACES: readonly Place[] = decode(data);
