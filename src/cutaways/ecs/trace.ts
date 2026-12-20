import type { Entity } from "./entity.ts";

export const VISIT = 1;
export const READ = 2;
export const WRITE = 4;
export const LOOKUP = 8;
export const SKIP = 16;

export const ENTITY_LANE = -1;

export class Touches {
  readonly cells = new Map<number, Map<Entity, number>>();
  readonly tables = new Set<number>();
  readonly drivers = new Set<number>();

  mark(lane: number, entity: Entity, flag: number): void {
    let lanes = this.cells.get(lane);
    if (!lanes) {
      lanes = new Map();
      this.cells.set(lane, lanes);
    }
    lanes.set(entity, (lanes.get(entity) ?? 0) | flag);
  }

  flags(lane: number, entity: Entity): number {
    return this.cells.get(lane)?.get(entity) ?? 0;
  }

  merge(other: Touches): void {
    for (const [lane, entries] of other.cells) for (const [entity, flag] of entries) this.mark(lane, entity, flag);
    for (const t of other.tables) this.tables.add(t);
    for (const d of other.drivers) this.drivers.add(d);
  }

  clear(): void {
    this.cells.clear();
    this.tables.clear();
    this.drivers.clear();
  }

  get size(): number {
    let n = 0;
    for (const entries of this.cells.values()) n += entries.size;
    return n;
  }
}
