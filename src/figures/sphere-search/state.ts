import { useSyncExternalStore } from "react";
import { getFigureState, subscribeFigure } from "../kit/flags";
import type { LatLon } from "./search.ts";

export const FIGURE = "sphere";
export const MISTAKES = ["narrow-box", "no-wrap", "pole", "first-n"] as const;
export type Mistake = (typeof MISTAKES)[number];

export interface SearchState {
  readonly origin: LatLon;
  readonly radiusKm: number;
  readonly view: LatLon;
  readonly jump: number;
}

interface Preset {
  origin: LatLon;
  radiusKm: number;
  view: LatLon;
}

const LONDON: LatLon = { lat: 51.51, lon: -0.13 };

const PRESETS: Record<Mistake, Preset> = {
  "narrow-box": { origin: LONDON, radiusKm: 3000, view: { lat: 53, lon: 14 } },
  "no-wrap": { origin: { lat: -18.14, lon: 178.43 }, radiusKm: 2000, view: { lat: -17, lon: -179 } },
  pole: { origin: { lat: 68.97, lon: 33.1 }, radiusKm: 2500, view: { lat: 72, lon: 33 } },
  "first-n": { origin: LONDON, radiusKm: 1000, view: { lat: 51, lon: 2 } },
};

const INITIAL: SearchState = { origin: LONDON, radiusKm: 3000, view: { lat: 52, lon: 10 }, jump: 0 };
const KEY = Symbol.for("naikidev.sphere-search");

interface Store {
  state: SearchState;
  listeners: Set<() => void>;
  active: Mistake | null;
  following: boolean;
}

function store(): Store {
  const host = globalThis as typeof globalThis & { [KEY]?: Store };
  host[KEY] ??= { state: INITIAL, listeners: new Set(), active: null, following: false };
  return host[KEY];
}

function set(next: SearchState): void {
  const s = store();
  s.state = next;
  s.listeners.forEach((listener) => listener());
}

export function activeMistake(): Mistake | null {
  const flags = getFigureState(FIGURE).flags;
  return MISTAKES.find((m) => flags[m]) ?? null;
}

export function setOrigin(origin: LatLon): void {
  set({ ...store().state, origin });
}

export function setRadius(radiusKm: number): void {
  set({ ...store().state, radiusKm });
}

function follow(): void {
  const s = store();
  const mistake = activeMistake();
  if (mistake === s.active) return;
  s.active = mistake;
  if (!mistake) return;
  const preset = PRESETS[mistake];
  set({ ...preset, jump: s.state.jump + 1 });
}

if (typeof window !== "undefined" && !store().following) {
  store().following = true;
  subscribeFigure(FIGURE, follow);
  follow();
}

export function useSearchState(): SearchState {
  return useSyncExternalStore(
    (listener) => {
      const { listeners } = store();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => store().state,
    () => INITIAL,
  );
}
