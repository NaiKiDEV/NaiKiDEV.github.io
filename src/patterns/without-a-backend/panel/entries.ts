export interface Rule {
  readonly stale: number;
  readonly limit: number;
  readonly max: number;
}

export interface Held {
  readonly hash: string;
  readonly key: readonly unknown[];
  readonly updatedAt: number;
}

export interface Saved extends Held {
  readonly size: number;
}

export interface Gone extends Saved {
  readonly age: number;
}

export type State = "fresh" | "stale" | "expired" | "dropped" | "memory";

export interface Mark {
  readonly id: string;
  readonly key: readonly unknown[];
  readonly age: number;
  readonly size: number | null;
  readonly state: State;
  readonly row: number;
  readonly held: boolean;
  readonly shared: boolean;
}

export interface Shelf {
  readonly marks: readonly Mark[];
  readonly kept: number;
  readonly more: number;
}

export interface Input {
  readonly saved: readonly Saved[];
  readonly held: readonly Held[];
  readonly gone: readonly Gone[];
  readonly now: number;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function span(ms: number): string {
  if (!Number.isFinite(ms)) return "never";
  if (ms < MINUTE) return `${Math.max(0, Math.floor(ms / 1000))} s`;
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)} h`;
  return `${Math.floor(ms / DAY)} d`;
}

export function bytes(n: number): string {
  return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} kB`;
}

export function keyText(key: readonly unknown[]): string {
  return `[${key.map((part) => JSON.stringify(part)).join(", ")}]`;
}

const idOf = (entry: Held): string => `${entry.hash}:${entry.updatedAt}`;
const newest = (a: Held, b: Held): number => b.updatedAt - a.updatedAt;

function stateOf(rule: Rule, age: number): State {
  if (age > rule.limit) return "expired";
  return age >= rule.stale ? "stale" : "fresh";
}

export function shelfOf(rule: Rule, { saved, held, gone, now }: Input): Shelf {
  const goneIds = new Set(gone.map(idOf));
  const heldIds = new Set(held.map(idOf));
  const live = saved.filter((entry) => !goneIds.has(idOf(entry)));
  const savedIds = new Set(live.map(idOf));
  const unsaved = held.filter((entry) => !savedIds.has(idOf(entry)));
  const ranked = [...live, ...unsaved].sort(newest);
  const marks: Mark[] = ranked.slice(0, rule.max + 1).map((entry, row) => {
    const age = now - entry.updatedAt;
    const size = "size" in entry ? (entry as Saved).size : null;
    return { id: idOf(entry), key: entry.key, age, size, state: size === null ? "memory" : stateOf(rule, age), row, held: heldIds.has(idOf(entry)), shared: false };
  });
  const dropped = gone
    .filter((entry) => !heldIds.has(idOf(entry)))
    .sort(newest)
    .slice(0, rule.max)
    .map((entry, row): Mark => ({ id: idOf(entry), key: entry.key, age: entry.age, size: entry.size, state: "dropped", row, held: false, shared: row < marks.length }));
  return { marks: [...marks, ...dropped], kept: live.length, more: Math.max(ranked.length - rule.max - 1, 0) };
}

export interface ShelfFrame {
  readonly narrow: boolean;
  readonly width: number;
  readonly pad: number;
  readonly head: number;
  readonly pitch: number;
  readonly memory: number;
  readonly from: number;
  readonly limit: number;
  readonly right: number;
  readonly tops: readonly number[];
}

const MAX_PITCH = 25;

export function shelfFrame(width: number, height: number, rows: readonly number[]): ShelfFrame {
  const narrow = width < 480;
  const pad = narrow ? 10 : 14;
  const total = rows.reduce((sum, n) => sum + n, 0);
  const head = height > 320 ? 32 : height > 190 ? 19 : 17;
  const gap = height > 320 ? 12 : height > 190 ? 5 : 2;
  const free = height - (gap + head) * rows.length;
  const pitch = Math.min(Math.max(Math.floor((free * 2) / total) / 2, 1), MAX_PITCH);
  const used = rows.length * (head + gap) + total * pitch;
  const right = width - pad;
  const from = narrow ? 128 : 282;
  const tops: number[] = [];
  let y = Math.max((height - used) / 2, 0);
  for (const n of rows) {
    tops.push(Math.round(y));
    y += head + gap + n * pitch;
  }
  return { narrow, width, pad, head, pitch, memory: narrow ? 98 : 252, from, limit: right - (narrow ? 92 : 106), right, tops };
}

export function placeAt(mark: Mark, rule: Rule, frame: ShelfFrame): number {
  if (mark.state === "memory") return frame.memory + 9;
  if (mark.age > rule.limit || mark.state === "dropped") return frame.limit + 10;
  return frame.from + (mark.age / rule.limit) * (frame.limit - frame.from);
}
