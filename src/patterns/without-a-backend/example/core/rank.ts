import type { Candidate } from "./places";
import { bestDay, type DayForecast, type ScoredDay } from "./score";

export interface RankedPlace extends Candidate {
  readonly best: ScoredDay | null;
  readonly versusHome: number | null;
}

export function rankPlaces(candidates: readonly Candidate[], forecasts: readonly (readonly DayForecast[])[], home: ScoredDay | null): RankedPlace[] {
  return candidates
    .map((candidate, i) => {
      const best = bestDay(forecasts[i] ?? []);
      const versusHome = best && home ? best.score - home.score : null;
      return { ...candidate, best, versusHome };
    })
    .sort((a, b) => (b.best?.score ?? -1) - (a.best?.score ?? -1) || a.distanceKm - b.distanceKm);
}

export function unranked(candidates: readonly Candidate[]): RankedPlace[] {
  return candidates.map((candidate) => ({ ...candidate, best: null, versusHome: null }));
}
