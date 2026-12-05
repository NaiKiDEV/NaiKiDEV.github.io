import type { Sample } from "./recorder";
import type { QueryId, Snap } from "./queries";

export interface Run<V> {
  readonly from: number;
  readonly to: number;
  readonly value: V;
}

export function runs<V>(samples: readonly Sample[], id: QueryId, pick: (snap: Snap) => V | null, now: number): readonly Run<V>[] {
  return samples.reduce<Run<V>[]>((acc, sample, i) => {
    const value = pick(sample.snaps[id]);
    const to = samples[i + 1]?.t ?? now;
    const last = acc[acc.length - 1];
    if (value === null) return acc;
    if (last && last.value === value && last.to === sample.t) return [...acc.slice(0, -1), { ...last, to }];
    return [...acc, { from: sample.t, to, value }];
  }, []);
}

export interface Span {
  readonly x: string;
  readonly width: string;
}

export function span(from: number, to: number, start: number, length: number): Span | null {
  const a = Math.max(from, start);
  const b = Math.min(to, start + length);
  if (b <= a) return null;
  return { x: `${((a - start) / length) * 100}%`, width: `${((b - a) / length) * 100}%` };
}

export function pct(t: number, start: number, length: number): number | null {
  if (t < start || t > start + length) return null;
  return ((t - start) / length) * 100;
}

export function gridTimes(t0: number, start: number, length: number, every: number): readonly number[] {
  const first = t0 + Math.max(0, Math.ceil((start - t0) / every)) * every;
  return Array.from({ length: Math.floor(length / every) + 1 }, (_, i) => first + i * every).filter((t) => t <= start + length);
}

export function anchor(p: number): "start" | "middle" | "end" {
  return p < 3 ? "start" : p > 97 ? "end" : "middle";
}

export function spaced<T>(items: readonly T[], at: (item: T) => number, gap: number): readonly T[] {
  return [...items]
    .sort((a, b) => at(b) - at(a))
    .reduce<T[]>((kept, item) => {
      const last = kept[kept.length - 1];
      return last === undefined || at(last) - at(item) >= gap ? [...kept, item] : kept;
    }, []);
}

export const dataPhase = (snap: Snap): "fresh" | "stale" | null => (!snap.exists || !snap.hasData ? null : snap.stale ? "stale" : "fresh");

export const fetchPhase = (snap: Snap): "fetching" | "paused" | null => (!snap.exists || snap.fetch === "idle" ? null : snap.fetch);

export const watchPhase = (snap: Snap): number | null => (!snap.exists ? null : Math.min(snap.observers, 2));
