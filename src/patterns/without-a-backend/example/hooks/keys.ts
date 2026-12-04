const HOUR = 3_600_000;

export const FORECAST_DAYS = 3;
export const RADIUS_KM = 100;
export const FORECAST_STALE_MS = 2 * HOUR;
export const CLIMATE_STALE_MS = Infinity;

export function forecastKey(homeId: string) {
  return ["forecasts", homeId, FORECAST_DAYS] as const;
}

export function climateKey(homeId: string, month: string) {
  return ["climate", homeId, month] as const;
}
