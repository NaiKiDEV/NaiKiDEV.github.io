import { inBoxNoWrap, naiveBox, poleBlindBox, topByPopulation } from "./mistakes.ts";
import { boundingBox, haversineKm, inBox, placesWithin, spreadPick, type Box, type Hit, type LatLon, type Place } from "./search.ts";
import type { Mistake } from "./state.ts";

export const LIMIT = 30;

export const OUTSIDE = 0;
export const CHECKED = 1;
export const RETURNED = 2;
export const MISSED = 3;
export const EXTRA = 4;

export interface SearchRun {
  readonly box: Box;
  readonly wraps: boolean;
  readonly states: Uint8Array;
  readonly returned: number;
  readonly checked: number;
  readonly missed: number;
  readonly extra: number;
}

function boxFor(mistake: Mistake | null, origin: LatLon, radiusKm: number): Box {
  if (mistake === "narrow-box") return naiveBox(origin, radiusKm);
  if (mistake === "pole") return poleBlindBox(origin, radiusKm);
  return boundingBox(origin, radiusKm);
}

function count(states: Uint8Array, state: number): number {
  let n = 0;
  for (const s of states) if (s === state) n++;
  return n;
}

function finish(box: Box, wraps: boolean, states: Uint8Array, checked: number): SearchRun {
  return {
    box,
    wraps,
    states,
    checked,
    returned: count(states, RETURNED) + count(states, EXTRA),
    missed: count(states, MISSED),
    extra: count(states, EXTRA),
  };
}

function limited(places: readonly Place[], origin: LatLon, radiusKm: number, box: Box): SearchRun {
  const index = new Map(places.map((p, i) => [p, i]));
  const states = new Uint8Array(places.length);
  let checked = 0;
  places.forEach((p, i) => {
    if (inBox(box, origin, p)) {
      checked++;
      states[i] = CHECKED;
    }
  });
  const hits = placesWithin(places, origin, radiusKm);
  const kept = new Set<Hit>(topByPopulation(hits, LIMIT));
  const fair = new Set<Hit>(spreadPick(hits, origin, radiusKm, LIMIT));
  for (const hit of hits) {
    const i = index.get(hit.place) ?? -1;
    if (i < 0) continue;
    if (kept.has(hit)) states[i] = fair.has(hit) ? RETURNED : EXTRA;
    else if (fair.has(hit)) states[i] = MISSED;
  }
  return finish(box, true, states, checked);
}

export function runSearch(places: readonly Place[], origin: LatLon, radiusKm: number, mistake: Mistake | null): SearchRun {
  const box = boxFor(mistake, origin, radiusKm);
  if (mistake === "first-n") return limited(places, origin, radiusKm, box);

  const wraps = mistake !== "no-wrap";
  const passes = wraps ? inBox : inBoxNoWrap;
  const states = new Uint8Array(places.length);
  const returned = mistake === null ? new Set(placesWithin(places, origin, radiusKm).map((h) => h.place)) : null;
  let checked = 0;

  places.forEach((p, i) => {
    const pass = passes(box, origin, p);
    if (pass) checked++;
    const inside = haversineKm(origin, p) <= radiusKm;
    const found = returned ? returned.has(p) : pass && inside;
    if (found) states[i] = inside ? RETURNED : EXTRA;
    else if (inside) states[i] = MISSED;
    else if (pass) states[i] = CHECKED;
  });

  return finish(box, wraps, states, checked);
}
