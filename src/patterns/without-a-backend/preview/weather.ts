const DAY_MS = 86_400_000;
const TILT_DEG = 23.44;

export interface Daily {
  readonly [variable: string]: readonly (number | string)[];
}

export const UNITS: Readonly<Record<string, string>> = {
  time: "iso8601",
  sunshine_duration: "s",
  daylight_duration: "s",
  cloud_cover_mean: "%",
  precipitation_probability_max: "%",
  temperature_2m_max: "°C",
};

interface Day {
  readonly sunshine_duration: number;
  readonly daylight_duration: number;
  readonly cloud_cover_mean: number;
  readonly precipitation_probability_max: number;
  readonly temperature_2m_max: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function noise(lat: number, lon: number, day: number, salt: number): number {
  const x = Math.sin(lat * 127.1 + lon * 311.7 + day * 74.7 + salt * 19.19) * 43758.5453;
  return x - Math.floor(x);
}

function dayNumber(date: string): number {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
}

function dayOfYear(date: string): number {
  const start = Date.parse(`${date.slice(0, 4)}-01-01T00:00:00Z`);
  return Math.floor((Date.parse(`${date}T00:00:00Z`) - start) / DAY_MS) + 1;
}

function daylightSeconds(lat: number, date: string): number {
  const declination = ((TILT_DEG * Math.PI) / 180) * Math.sin((2 * Math.PI * (284 + dayOfYear(date))) / 365);
  const cosHour = clamp(-Math.tan((lat * Math.PI) / 180) * Math.tan(declination), -1, 1);
  return Math.round(((2 * Math.acos(cosHour) * 180) / Math.PI / 15) * 3600);
}

function weatherOn(lat: number, lon: number, date: string): Day {
  const n = dayNumber(date);
  const front = Math.sin(lon * 0.8 + n * 1.1 + lat * 0.5);
  const cloud = Math.round(clamp(55 + 38 * front + 30 * (noise(lat, lon, n, 1) - 0.5), 4, 100));
  const daylight = daylightSeconds(lat, date);
  const sunshine = Math.round(daylight * Math.pow((100 - cloud) / 100, 1.2) * 0.92);
  const rain = Math.round(clamp(cloud * 0.9 - 28 + 30 * noise(lat, lon, n, 2), 0, 100));
  const season = 8.5 - 13 * Math.cos((2 * Math.PI * (dayOfYear(date) - 20)) / 365);
  const temp = Math.round((season - (cloud - 50) * 0.03 + 4 * (noise(lat, lon, n, 3) - 0.5)) * 10) / 10;
  return { sunshine_duration: sunshine, daylight_duration: daylight, cloud_cover_mean: cloud, precipitation_probability_max: rain, temperature_2m_max: temp };
}

export function isoDate(at: Date): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

export function datesFrom(start: string, count: number): string[] {
  const first = Date.parse(`${start}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(first + i * DAY_MS).toISOString().slice(0, 10));
}

export function datesBetween(start: string, end: string): string[] {
  const count = dayNumber(end) - dayNumber(start) + 1;
  return count > 0 ? datesFrom(start, count) : [];
}

export function dailyFor(lat: number, lon: number, dates: readonly string[], variables: readonly string[]): Daily {
  const days = dates.map((date) => weatherOn(lat, lon, date));
  const daily: Record<string, readonly (number | string)[]> = { time: dates };
  for (const name of variables) {
    if (name in UNITS && name !== "time") daily[name] = days.map((day) => day[name as keyof Day]);
  }
  return daily;
}
