import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchForecasts } from "../api/open-meteo";
import { candidatesAround, PLACES, type Candidate, type Place } from "../core/places";
import { rankPlaces, unranked, type RankedPlace } from "../core/rank";
import { bestDay, type ScoredDay } from "../core/score";
import { FORECAST_DAYS, FORECAST_STALE_MS, forecastKey, RADIUS_KM } from "./keys";

export interface SunnyPlaces {
  readonly candidates: readonly Candidate[];
  readonly home: ScoredDay | null;
  readonly places: readonly RankedPlace[];
  readonly isOffline: boolean;
  readonly isLoading: boolean;
  readonly failed: boolean;
}

export function useSunnyPlaces(home: Place): SunnyPlaces {
  const candidates = useMemo(() => candidatesAround(home, PLACES, RADIUS_KM), [home]);

  const forecasts = useQuery({
    queryKey: forecastKey(home.id),
    queryFn: () => fetchForecasts([home, ...candidates.map((c) => c.place)], FORECAST_DAYS),
    staleTime: FORECAST_STALE_MS,
  });

  const homeBest = useMemo(() => (forecasts.data ? bestDay(forecasts.data[0] ?? []) : null), [forecasts.data]);

  const places = useMemo(
    () => (forecasts.data ? rankPlaces(candidates, forecasts.data.slice(1), homeBest) : unranked(candidates)),
    [forecasts.data, candidates, homeBest],
  );

  return {
    candidates,
    home: homeBest,
    places,
    isOffline: forecasts.fetchStatus === "paused",
    isLoading: forecasts.fetchStatus === "fetching" && !forecasts.data,
    failed: forecasts.isError && !forecasts.data,
  };
}
