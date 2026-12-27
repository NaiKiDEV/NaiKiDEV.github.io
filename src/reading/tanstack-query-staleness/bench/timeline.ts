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
  return items.reduce<readonly T[]>((kept, item) => (kept.every((k) => Math.abs(at(k) - at(item)) >= gap) ? [...kept, item] : kept), []);
}
