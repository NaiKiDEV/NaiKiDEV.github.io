import type { ComponentType, Part, Values } from "./component.ts";
import { indexOf, type Entity } from "./entity.ts";
import { checkQuery, grow, guardRead, guardWrite, type Cursor, type IterOptions, type Query, type Storage } from "./storage.ts";
import { ENTITY_LANE, LOOKUP, READ, SKIP, VISIT, WRITE } from "./trace.ts";

const FIRST_CAPACITY = 8;

export class SparseSet {
  readonly type: ComponentType;
  sparse: Int32Array = new Int32Array(0);
  dense: Float64Array = new Float64Array(FIRST_CAPACITY);
  fields: Float64Array[];
  ticks: Float64Array;
  length = 0;
  capacity = FIRST_CAPACITY;
  written = 0;

  constructor(type: ComponentType) {
    this.type = type;
    this.fields = type.fields.map(() => new Float64Array(FIRST_CAPACITY));
    this.ticks = new Float64Array(type.tag ? 0 : FIRST_CAPACITY);
  }

  fork(): SparseSet {
    const next = new SparseSet(this.type);
    next.sparse = this.sparse.slice();
    next.dense = this.dense.slice();
    next.fields = this.fields.map((f) => f.slice());
    next.ticks = this.ticks.slice();
    next.length = this.length;
    next.capacity = this.capacity;
    return next;
  }

  position(entity: Entity): number {
    const index = indexOf(entity);
    if (index >= this.sparse.length) return -1;
    const at = this.sparse[index] ?? -1;
    return at >= 0 && this.dense[at] === entity ? at : -1;
  }

  has(entity: Entity): boolean {
    return this.position(entity) >= 0;
  }

  private reach(index: number): void {
    if (index < this.sparse.length) return;
    const next = new Int32Array(Math.max(index + 1, this.sparse.length * 2, 16)).fill(-1);
    next.set(this.sparse);
    this.sparse = next;
  }

  write(at: number, values: Values | undefined, tick: number): void {
    if (this.type.tag) return;
    this.type.fields.forEach((f, i) => {
      const array = this.fields[i];
      if (array) array[at] = values?.[f] ?? 0;
    });
    this.ticks[at] = tick;
    this.written += this.type.fields.length;
  }

  add(entity: Entity, values: Values | undefined, tick: number): void {
    const found = this.position(entity);
    if (found >= 0) {
      this.write(found, values, tick);
      return;
    }
    if (this.length === this.capacity) {
      this.capacity *= 2;
      this.dense = grow(this.dense, this.capacity);
      this.fields = this.fields.map((f) => grow(f, this.capacity));
      if (!this.type.tag) this.ticks = grow(this.ticks, this.capacity);
    }
    const at = this.length++;
    const index = indexOf(entity);
    this.reach(index);
    this.dense[at] = entity;
    this.written++;
    this.sparse[index] = at;
    this.write(at, values, tick);
  }

  remove(entity: Entity): boolean {
    const at = this.position(entity);
    if (at < 0) return false;
    const last = this.length - 1;
    if (at !== last) {
      const moved = this.dense[last] ?? 0;
      this.dense[at] = moved;
      this.written += 1 + this.fields.length;
      for (const f of this.fields) f[at] = f[last] ?? 0;
      if (!this.type.tag) this.ticks[at] = this.ticks[last] ?? 0;
      this.sparse[indexOf(moved)] = at;
    }
    this.sparse[indexOf(entity)] = -1;
    this.length = last;
    return true;
  }
}

class SetCursor implements Cursor {
  entity: Entity = 0;
  driver: SparseSet | null = null;
  at = 0;
  readonly sets: readonly SparseSet[];
  readonly options: IterOptions;

  constructor(sets: readonly SparseSet[], options: IterOptions) {
    this.sets = sets;
    this.options = options;
  }

  private slot(type: ComponentType): { set: SparseSet; at: number } {
    if (this.driver?.type.id === type.id) return { set: this.driver, at: this.at };
    const set = this.sets[type.id];
    if (!set) throw new Error(`Unknown component ${type.name}`);
    this.options.trace?.mark(type.id, this.entity, LOOKUP);
    const at = set.position(this.entity);
    if (at < 0) throw new Error(`Entity has no ${type.name}`);
    return { set, at };
  }

  get(type: ComponentType, field: string): number {
    guardRead(this.options, type);
    const { set, at } = this.slot(type);
    this.options.trace?.mark(type.id, this.entity, READ);
    return set.fields[type.field[field] ?? -1]?.[at] ?? 0;
  }

  set(type: ComponentType, field: string, value: number): void {
    guardWrite(this.options, type);
    const { set, at } = this.slot(type);
    const values = set.fields[type.field[field] ?? -1];
    if (!values) throw new Error(`${type.name} has no field ${field}`);
    values[at] = value;
    set.ticks[at] = this.options.tick;
    this.options.trace?.mark(type.id, this.entity, WRITE);
  }
}

export class SparseStorage implements Storage {
  readonly kind = "sparse" as const;
  readonly sets: readonly SparseSet[];

  constructor(types: readonly ComponentType[], sets: SparseSet[] = []) {
    for (const t of types) sets[t.id] ??= new SparseSet(t);
    this.sets = sets;
  }

  fork(): SparseStorage {
    const sets = this.sets.map((s) => s.fork());
    return new SparseStorage(
      sets.map((s) => s.type),
      sets,
    );
  }

  get written(): number {
    return this.sets.reduce((n, s) => n + s.written, 0);
  }

  private setOf(type: ComponentType): SparseSet {
    const set = this.sets[type.id];
    if (!set) throw new Error(`Unknown component ${type.name}`);
    return set;
  }

  insert(entity: Entity, parts: readonly Part[], tick: number): void {
    for (const [type, values] of parts) this.setOf(type).add(entity, values, tick);
  }

  delete(entity: Entity): void {
    for (const set of this.sets) set?.remove(entity);
  }

  add(entity: Entity, type: ComponentType, values: Values | undefined, tick: number): void {
    this.setOf(type).add(entity, values, tick);
  }

  remove(entity: Entity, type: ComponentType): void {
    this.setOf(type).remove(entity);
  }

  has(entity: Entity, type: ComponentType): boolean {
    return this.setOf(type).has(entity);
  }

  private slot(entity: Entity, type: ComponentType): { set: SparseSet; at: number } {
    const set = this.setOf(type);
    const at = set.position(entity);
    if (at < 0) throw new Error(`Entity has no ${type.name}`);
    return { set, at };
  }

  get(entity: Entity, type: ComponentType, field: string): number {
    const { set, at } = this.slot(entity, type);
    return set.fields[type.field[field] ?? -1]?.[at] ?? 0;
  }

  set(entity: Entity, type: ComponentType, field: string, value: number, tick: number): void {
    const { set, at } = this.slot(entity, type);
    const values = set.fields[type.field[field] ?? -1];
    if (!values) throw new Error(`${type.name} has no field ${field}`);
    values[at] = value;
    set.ticks[at] = tick;
  }

  tickOf(entity: Entity, type: ComponentType): number {
    const { set, at } = this.slot(entity, type);
    return set.ticks[at] ?? 0;
  }

  stamp(entity: Entity, type: ComponentType, tick: number): void {
    if (type.tag) return;
    const { set, at } = this.slot(entity, type);
    set.ticks[at] = tick;
  }

  typesOf(entity: Entity): ComponentType[] {
    return this.sets.filter((s) => s?.has(entity)).map((s) => s.type);
  }

  driver(query: Query): SparseSet {
    let best: SparseSet | null = null;
    for (const c of query.all) {
      const set = this.setOf(c);
      if (!best || set.length < best.length) best = set;
    }
    if (!best) throw new Error("A query needs at least one required component");
    return best;
  }

  each(query: Query, options: IterOptions, visit: (cursor: Cursor) => void): void {
    checkQuery(query);
    const driver = this.driver(query);
    const others = query.all.filter((c) => c.id !== driver.type.id).map((c) => this.setOf(c));
    const none = (query.none ?? []).map((c) => this.setOf(c));
    const changed = (query.changed ?? []).map((c) => this.setOf(c));
    const trace = options.trace;
    trace?.drivers.add(driver.type.id);
    const cursor = new SetCursor(this.sets, options);
    cursor.driver = driver;
    const length = driver.length;
    for (let at = 0; at < length; at++) {
      const entity = driver.dense[at] ?? 0;
      trace?.mark(driver.type.id, entity, VISIT);
      let ok = true;
      for (const set of others) {
        trace?.mark(set.type.id, entity, LOOKUP);
        if (!set.has(entity)) {
          ok = false;
          break;
        }
      }
      if (ok) {
        for (const set of none) {
          trace?.mark(set.type.id, entity, LOOKUP);
          if (set.has(entity)) {
            ok = false;
            break;
          }
        }
      }
      if (ok && changed.length) {
        for (const set of changed) {
          const pos = set === driver ? at : set.position(entity);
          if ((set.ticks[pos] ?? 0) <= options.since) {
            trace?.mark(set.type.id, entity, SKIP);
            ok = false;
            break;
          }
        }
      }
      if (!ok) continue;
      cursor.entity = entity;
      cursor.at = at;
      trace?.mark(ENTITY_LANE, entity, VISIT);
      visit(cursor);
    }
  }
}
