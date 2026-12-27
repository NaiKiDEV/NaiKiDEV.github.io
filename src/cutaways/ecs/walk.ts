import { ArchetypeStorage } from "./archetype.ts";
import type { Entity } from "./entity.ts";
import { SparseStorage } from "./sparse.ts";
import type { Query } from "./storage.ts";
import type { World } from "./world.ts";

export interface Segment {
  readonly lane: number;
  readonly start: number;
  readonly length: number;
}

export interface Walk {
  readonly query: Query;
  readonly segments: readonly Segment[];
  readonly start: number;
  readonly length: number;
}

export function walkOf(world: World, query: Query, start = 0): Walk {
  const segments: Segment[] = [];
  let at = start;
  const { storage } = world;
  if (storage instanceof ArchetypeStorage) {
    for (const t of storage.matching(query)) {
      if (!t.length) continue;
      segments.push({ lane: t.id, start: at, length: t.length });
      at += t.length;
    }
  } else if (storage instanceof SparseStorage) {
    const driver = storage.driver(query);
    if (driver.length) segments.push({ lane: driver.type.id, start: at, length: driver.length });
    at += driver.length;
  }
  return { query, segments, start, length: at - start };
}

export function walksOf(world: World, queries: readonly Query[]): Walk[] {
  const walks: Walk[] = [];
  let at = 0;
  for (const q of queries) {
    const walk = walkOf(world, q, at);
    walks.push(walk);
    at += walk.length;
  }
  return walks;
}

export function rowsWalked(walks: readonly Walk[]): number {
  return walks.reduce((n, w) => n + w.length, 0);
}

export function reached(walks: readonly Walk[], lane: number, rows: number): number {
  let most = 0;
  for (const w of walks) for (const s of w.segments) if (s.lane === lane) most = Math.max(most, Math.min(s.length, Math.max(0, rows - s.start)));
  return most;
}

export function currentStop(walks: readonly Walk[], rows: number): { lane: number; at: number } | null {
  for (const w of walks) for (const s of w.segments) if (rows >= s.start && rows < s.start + s.length) return { lane: s.lane, at: Math.floor(rows - s.start) };
  return null;
}

export function placeOf(world: World, entity: Entity, lane?: number): { lane: number; at: number } | null {
  const { storage } = world;
  if (storage instanceof ArchetypeStorage) {
    const found = storage.locate(entity);
    return found ? { lane: found.table.id, at: found.row } : null;
  }
  if (storage instanceof SparseStorage && lane !== undefined) {
    const at = storage.sets[lane]?.position(entity) ?? -1;
    return at >= 0 ? { lane, at } : null;
  }
  return null;
}

export function passed(world: World, walks: readonly Walk[], entity: Entity, rows: number): boolean {
  for (const w of walks) {
    for (const s of w.segments) {
      const place = placeOf(world, entity, s.lane);
      if (place && place.lane === s.lane && s.start + place.at < rows) return true;
    }
  }
  return false;
}

export function lookups(storage: SparseStorage, query: Query): number {
  const driver = storage.driver(query);
  const checks = [...query.all.filter((c) => c.id !== driver.type.id).map((c) => ({ set: storage.sets[c.id]!, want: true })), ...(query.none ?? []).map((c) => ({ set: storage.sets[c.id]!, want: false }))];
  let n = 0;
  for (let at = 0; at < driver.length; at++) {
    const entity = driver.dense[at] ?? 0;
    for (const c of checks) {
      n++;
      if (c.set.has(entity) !== c.want) break;
    }
  }
  return n;
}
