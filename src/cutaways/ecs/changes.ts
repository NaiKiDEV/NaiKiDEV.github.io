import { ArchetypeStorage } from "./archetype.ts";
import type { ComponentType } from "./component.ts";
import type { Entity } from "./entity.ts";
import { SparseStorage } from "./sparse.ts";
import type { Query } from "./storage.ts";
import type { World } from "./world.ts";

export interface Tick {
  readonly entity: Entity;
  readonly tick: number;
}

export interface Group {
  readonly name: string;
  readonly rows: readonly Tick[];
  readonly newest: number;
}

export function ticksOf(world: World, type: ComponentType): Tick[] {
  const out: Tick[] = [];
  const { storage } = world;
  if (storage instanceof ArchetypeStorage) {
    for (const t of storage.tables) {
      const c = t.column.get(type.id);
      if (c) for (let row = 0; row < t.length; row++) out.push({ entity: t.entities[row] ?? 0, tick: c.ticks[row] ?? 0 });
    }
  } else if (storage instanceof SparseStorage) {
    const s = storage.sets[type.id];
    if (s) for (let at = 0; at < s.length; at++) out.push({ entity: s.dense[at] ?? 0, tick: s.ticks[at] ?? 0 });
  }
  return out;
}

export function groupsOf(world: World, query: Query): Group[] {
  const type = query.changed?.[0];
  if (!type) return [];
  const { storage } = world;
  if (storage instanceof ArchetypeStorage) {
    return storage.matching(query).map((t) => {
      const c = t.column.get(type.id);
      const rows = Array.from({ length: t.length }, (_, row) => ({ entity: t.entities[row] ?? 0, tick: c?.ticks[row] ?? 0 }));
      return { name: `${t.types.some((x) => x.name === "Burning") ? "Burning units" : "Units"}`, rows, newest: Math.max(0, ...rows.map((r) => r.tick)) };
    });
  }
  const rows = ticksOf(world, type);
  return [{ name: `${type.name} set`, rows, newest: Math.max(0, ...rows.map((r) => r.tick)) }];
}

export interface Filtered {
  readonly read: number;
  readonly run: number;
}

export function perEntity(groups: readonly Group[], since: number): Filtered {
  return { read: groups.reduce((n, g) => n + g.rows.length, 0), run: groups.reduce((n, g) => n + g.rows.filter((r) => r.tick > since).length, 0) };
}

export function perGroup(groups: readonly Group[], since: number): Filtered {
  return { read: groups.length, run: groups.filter((g) => g.newest > since).reduce((n, g) => n + g.rows.length, 0) };
}
