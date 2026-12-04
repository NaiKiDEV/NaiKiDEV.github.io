import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchSunshine } from "../api/open-meteo";
import { averageHours, sameMonthLastYear } from "../core/climate";
import type { Candidate, Place } from "../core/places";
import { CLIMATE_STALE_MS, climateKey } from "./keys";

export function useLastYearSunshine(home: Place, candidates: readonly Candidate[]): ReadonlyMap<string, number> {
  const month = useMemo(() => sameMonthLastYear(new Date()), []);
  const points = useMemo(() => [home, ...candidates.map((c) => c.place)], [home, candidates]);

  const sunshine = useQuery({
    queryKey: climateKey(home.id, month.id),
    queryFn: () => fetchSunshine(points, month),
    staleTime: CLIMATE_STALE_MS,
  });

  return useMemo(() => {
    const byPlace = new Map<string, number>();
    sunshine.data?.forEach((days, i) => {
      const place = points[i];
      const hours = averageHours(days);
      if (place && hours !== null) byPlace.set(place.id, hours);
    });
    return byPlace;
  }, [sunshine.data, points]);
}
