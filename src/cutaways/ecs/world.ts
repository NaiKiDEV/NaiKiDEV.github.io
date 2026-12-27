import type { ComponentType, Part, Values } from "./component.ts";
import { Entities, type Entity } from "./entity.ts";
import { ArchetypeStorage } from "./archetype.ts";
import { SparseStorage } from "./sparse.ts";
import type { Cursor, IterOptions, Query, Storage, StorageKind } from "./storage.ts";

export class StructuralChangeError extends Error {}

export function createStorage(kind: StorageKind, types: readonly ComponentType[]): Storage {
  return kind === "archetype" ? new ArchetypeStorage() : new SparseStorage(types);
}

export class World {
  readonly types: readonly ComponentType[];
  readonly storage: Storage;
  entities = new Entities();
  pending = new Set<Entity>();
  tick = 1;
  iterating = 0;

  constructor(kind: StorageKind, types: readonly ComponentType[], storage: Storage = createStorage(kind, types)) {
    this.types = types;
    this.storage = storage;
  }

  fork(): World {
    const next = new World(this.kind, this.types, this.storage.fork());
    next.entities = this.entities.copy();
    next.pending = new Set(this.pending);
    next.tick = this.tick;
    return next;
  }

  get kind(): StorageKind {
    return this.storage.kind;
  }

  get count(): number {
    return this.entities.count - this.pending.size;
  }

  private guard(action: string): void {
    if (this.iterating > 0) {
      throw new StructuralChangeError(`Can't ${action} while a query is iterating; record it in a command buffer`);
    }
  }

  alive(entity: Entity): boolean {
    return this.entities.alive(entity) && !this.pending.has(entity);
  }

  reserve(): Entity {
    const entity = this.entities.allocate();
    this.pending.add(entity);
    return entity;
  }

  spawn(parts: readonly Part[] = []): Entity {
    this.guard("spawn");
    const entity = this.entities.allocate();
    this.storage.insert(entity, parts, this.tick);
    return entity;
  }

  place(entity: Entity, parts: readonly Part[]): boolean {
    this.guard("spawn");
    if (!this.pending.has(entity) || !this.entities.alive(entity)) return false;
    this.pending.delete(entity);
    this.storage.insert(entity, parts, this.tick);
    return true;
  }

  despawn(entity: Entity): boolean {
    this.guard("despawn");
    if (!this.alive(entity)) return false;
    this.storage.delete(entity);
    this.entities.release(entity);
    return true;
  }

  add(entity: Entity, type: ComponentType, values?: Values): boolean {
    this.guard(`add ${type.name}`);
    if (!this.alive(entity)) return false;
    this.storage.add(entity, type, values, this.tick);
    return true;
  }

  remove(entity: Entity, type: ComponentType): boolean {
    this.guard(`remove ${type.name}`);
    if (!this.alive(entity)) return false;
    this.storage.remove(entity, type);
    return true;
  }

  has(entity: Entity, type: ComponentType): boolean {
    return this.alive(entity) && this.storage.has(entity, type);
  }

  get(entity: Entity, type: ComponentType, field: string): number {
    if (!this.alive(entity)) throw new Error("Stale entity id");
    return this.storage.get(entity, type, field);
  }

  set(entity: Entity, type: ComponentType, field: string, value: number): void {
    if (!this.alive(entity)) throw new Error("Stale entity id");
    this.storage.set(entity, type, field, value, this.tick);
  }

  typesOf(entity: Entity): ComponentType[] {
    return this.alive(entity) ? this.storage.typesOf(entity) : [];
  }

  values(entity: Entity, type: ComponentType): Record<string, number> {
    const out: Record<string, number> = {};
    for (const f of type.fields) out[f] = this.storage.get(entity, type, f);
    return out;
  }

  query(query: Query, visit: (cursor: Cursor) => void, options: Partial<IterOptions> = {}): void {
    this.iterating++;
    try {
      this.storage.each(query, { since: 0, tick: this.tick, trace: null, reads: null, writes: null, ...options }, visit);
    } finally {
      this.iterating--;
    }
  }

  collect(query: Query): Entity[] {
    const out: Entity[] = [];
    this.query(query, (row) => out.push(row.entity));
    return out;
  }

  live(): Entity[] {
    const out: Entity[] = [];
    for (let i = 0; i < this.entities.size; i++) {
      const e = this.entities.current(i);
      if (e !== null && !this.pending.has(e)) out.push(e);
    }
    return out;
  }

  convert(kind: StorageKind): World {
    const next = new World(kind, this.types);
    next.entities = this.entities.copy();
    next.pending = new Set(this.pending);
    next.tick = this.tick;
    for (const entity of this.live()) {
      const types = this.storage.typesOf(entity);
      next.storage.insert(entity, types.map((t) => [t, this.values(entity, t)] as const), this.tick);
      for (const t of types) if (!t.tag) next.storage.stamp(entity, t, this.storage.tickOf(entity, t));
    }
    return next;
  }
}
