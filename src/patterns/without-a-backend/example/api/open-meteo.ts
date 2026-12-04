import type { Month } from "../core/climate";
import type { LatLon } from "../core/places";
import type { DayForecast } from "../core/score";

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive";
const SECONDS_PER_HOUR = 3600;
const DAILY = ["sunshine_duration", "daylight_duration", "cloud_cover_mean", "precipitation_probability_max", "temperature_2m_max"];

interface Daily {
  readonly time?: string[];
  readonly sunshine_duration?: (number | null)[];
  readonly daylight_duration?: (number | null)[];
  readonly cloud_cover_mean?: (number | null)[];
  readonly precipitation_probability_max?: (number | null)[];
  readonly temperature_2m_max?: (number | null)[];
}

interface Location {
  readonly daily?: Daily;
}

function coordinates(points: readonly LatLon[]): Record<string, string> {
  return {
    latitude: points.map((p) => p.lat.toFixed(3)).join(","),
    longitude: points.map((p) => p.lon.toFixed(3)).join(","),
  };
}

async function locations(url: string, count: number): Promise<Location[]> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`);
  const json: unknown = await response.json();
  const list = (Array.isArray(json) ? json : [json]) as Location[];
  if (list.length !== count) throw new Error(`Asked for ${count} places, got ${list.length}`);
  return list;
}

function hours(seconds: number | null | undefined): number {
  return (seconds ?? 0) / SECONDS_PER_HOUR;
}

function toDays(daily: Daily = {}): DayForecast[] {
  return (daily.time ?? []).map((date, i) => ({
    date,
    sunshineHours: hours(daily.sunshine_duration?.[i]),
    daylightHours: hours(daily.daylight_duration?.[i]),
    cloudCover: daily.cloud_cover_mean?.[i] ?? 100,
    rainChance: daily.precipitation_probability_max?.[i] ?? 0,
    tempMax: daily.temperature_2m_max?.[i] ?? 0,
  }));
}

export async function fetchForecasts(points: readonly LatLon[], days: number): Promise<DayForecast[][]> {
  const params = new URLSearchParams({ ...coordinates(points), daily: DAILY.join(","), forecast_days: String(days), timezone: "auto" });
  const found = await locations(`${FORECAST_URL}?${params}`, points.length);
  return found.map((location) => toDays(location.daily));
}

export async function fetchSunshine(points: readonly LatLon[], month: Month): Promise<number[][]> {
  const params = new URLSearchParams({ ...coordinates(points), start_date: month.start, end_date: month.end, daily: "sunshine_duration", timezone: "auto" });
  const found = await locations(`${ARCHIVE_URL}?${params}`, points.length);
  return found.map((location) => (location.daily?.sunshine_duration ?? []).map(hours));
}
