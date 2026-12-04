export interface DayForecast {
  readonly date: string;
  readonly sunshineHours: number;
  readonly daylightHours: number;
  readonly cloudCover: number;
  readonly rainChance: number;
  readonly tempMax: number;
}

export interface ScoredDay extends DayForecast {
  readonly score: number;
}

const IDEAL_MIN_C = 16;
const IDEAL_MAX_C = 26;
const COLD_SPAN_C = 20;
const HOT_SPAN_C = 12;
const SUN_WEIGHT = 0.6;
const WARMTH_WEIGHT = 0.25;
const RAIN_WEIGHT = 0.3;
const CLOUD_WEIGHT = 0.1;

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

export function warmth(tempMax: number): number {
  if (tempMax < IDEAL_MIN_C) return clamp(1 - (IDEAL_MIN_C - tempMax) / COLD_SPAN_C);
  if (tempMax > IDEAL_MAX_C) return clamp(1 - (tempMax - IDEAL_MAX_C) / HOT_SPAN_C);
  return 1;
}

export function scoreDay(day: DayForecast): number {
  const sun = day.daylightHours > 0 ? clamp(day.sunshineHours / day.daylightHours) : 0;
  const good = SUN_WEIGHT * sun + WARMTH_WEIGHT * warmth(day.tempMax);
  const bad = RAIN_WEIGHT * (day.rainChance / 100) + CLOUD_WEIGHT * (day.cloudCover / 100);
  return Math.round(clamp((good - bad) / (SUN_WEIGHT + WARMTH_WEIGHT)) * 100);
}

export function bestDay(days: readonly DayForecast[]): ScoredDay | null {
  let best: ScoredDay | null = null;
  for (const day of days) {
    const score = scoreDay(day);
    if (!best || score > best.score) best = { ...day, score };
  }
  return best;
}
