import { keyOf, sortTypes, type ComponentType, type Part, type Values } from "./component.ts";
import { indexOf, type Entity } from "./entity.ts";
import { checkQuery, grow, guardRead, guardWrite, queryKey, type Cursor, type IterOptions, type Query, type Storage } from "./storage.ts";
import { ENTITY_LANE, READ, SKIP, VISIT, WRITE } from "./trace.ts";

const FIRST_CAPACITY = 8;

export class Column {
  readonly type: ComponentType;
  fields: Float64Array[];
  ticks: Float64Array;

  constructor(type: ComponentType, capacity: number) {
    this.type = type;
    this.fields = type.fields.map(() => new Float64Array(capacity));
    this.ticks = new Float64Array(capacity);
  }

  resize(capacity: number): void {
    this.fields = this.fields.map((f) => grow(f, capacity));
    this.ticks = grow(this.ticks, capacity);
  }

  copyRow(from: number, to: number): void {
    for (const f of this.fields) f[to] = f[from] ?? 0;
    this.ticks[to] = this.ticks[from] ?? 0;
  }
}

export interface Edge {
  add?: Table;
  remove?: Table;
}

export class Table {
  readonly id: number;
  readonly types: readonly ComponentType[];
  readonly key: string;
  readonly columns: readonly Column[];
  readonly column = new Map<number, Column>();
  readonly has = new Set<number>();
  readonly edges = new Map<number, Edge>();
  entities: Float64Array;
  length = 0;
  capacity = FIRST_CAPACITY;

  constructor(id: number, types: readonly ComponentType[]) {
    this.id = id;
    this.types = types;
    this.key = keyOf(types);
    this.columns = types.filter((t) => !t.tag).map((t) => new Column(t, this.capacity));
    for (const c of this.columns) this.column.set(c.type.id, c);
    for (const t of types) this.has.add(t.id);
    this.entities = new Float64Array(this.capacity);
  }

  push(entity: Entity): number {
    if (this.length === this.capacity) {
      this.capacity *= 2;
      this.entities = grow(this.entities, this.capacity);
      for (const c of this.columns) c.resize(this.capacity);
    }
    const row = this.length++;
    this.entities[row] = entity;
    return row;
  }

  swapRemove(row: number): Entity | null {
    const last = this.length - 1;
    this.length = last;
    if (row === last) return null;
    const moved = this.entities[last] ?? 0;
    this.entities[row] = moved;
    for (const c of this.columns) c.copyRow(last, row);
    return moved;
  }

  matches(query: Query): boolean {
    return query.all.every((c) => this.has.has(c.id)) && !(query.none ?? []).some((c) => this.has.has(c.id));
  }
}

interface Cached {
  readonly query: Query;
  readonly tables: Table[];
}

class TableCursor implements Cursor {
  entity: Entity = 0;
  table: Table | null = null;
  row = 0;
  readonly options: IterOptions;

  constructor(options: IterOptions) {
    this.options = options;
  }

  private col(type: ComponentType): Column {
    const col = this.table?.column.get(type.id);
    if (!col) throw new Error(`${type.name} is not in this table`);
    return col;
  }

  get(type: ComponentType, field: string): number {
    guardRead(this.options, type);
    const col = this.col(type);
    this.options.trace?.mark(type.id, this.entity, READ);
    return col.fields[type.field[field] ?? -1]?.[this.row] ?? 0;
  }

  set(type: ComponentType, field: string, value: number): void {
    guardWrite(this.options, type);
    const col = this.col(type);
    const values = col.fields[type.field[field] ?? -1];
    if (!values) throw new Error(`${type.name} has no field ${field}`);
    values[this.row] = value;
    col.ticks[this.row] = this.options.tick;
    this.options.trace?.mark(type.id, this.entity, WRITE);
  }
}

export interface ArchetypeStats {
  moves: number;
  edgeHits: number;
  edgeMisses: number;
  tablesCreated: number;
}

export class ArchetypeStorage implements Storage {
  readonly kind = "archetype" as const;
  readonly tables: Table[] = [];
  readonly byKey = new Map<string, Table>();
  readonly cache = new Map<string, Cached>();
  readonly stats: ArchetypeStats = { moves: 0, edgeHits: 0, edgeMisses: 0, tablesCreated: 0 };
  tableOf: number[] = [];
  rowOf: number[] = [];

  table(types: readonly ComponentType[]): Table {
    const sorted = sortTypes(types);
    const key = keyOf(sorted);
    const found = this.byKey.get(key);
    if (found) return found;
    const table = new Table(this.tables.length, sorted);
    this.tables.push(table);
    this.byKey.set(key, table);
    this.stats.tablesCreated++;
    for (const cached of this.cache.values()) if (table.matches(cached.query)) cached.tables.push(table);
    return table;
  }

  matching(query: Query): readonly Table[] {
    const key = queryKey(query);
    let cached = this.cache.get(key);
    if (!cached) {
      cached = { query, tables: this.tables.filter((t) => t.matches(query)) };
      this.cache.set(key, cached);
    }
    return cached.tables;
  }

  locate(entity: Entity): { table: Table; row: number } | null {
    const index = indexOf(entity);
    const table = this.tables[this.tableOf[index] ?? -1];
    const row = this.rowOf[index] ?? -1;
    if (!table || row < 0 || row >= table.length || table.entities[row] !== entity) return null;
    return { table, row };
  }

  private at(entity: Entity): { table: Table; row: number } {
    const found = this.locate(entity);
    if (!found) throw new Error("Entity is not stored");
    return found;
  }

  private place(entity: Entity, table: Table, row: number): void {
    const index = indexOf(entity);
    this.tableOf[index] = table.id;
    this.rowOf[index] = row;
  }

  private write(table: Table, row: number, type: ComponentType, values: Values | undefined, tick: number): void {
    const col = table.column.get(type.id);
    if (!col) return;
    type.fields.forEach((f, i) => {
      const array = col.fields[i];
      if (array) array[row] = values?.[f] ?? 0;
    });
    col.ticks[row] = tick;
  }

  private edge(from: Table, type: ComponentType, adding: boolean): Table {
    let edge = from.edges.get(type.id);
    const hit = adding ? edge?.add : edge?.remove;
    if (hit) {
      this.stats.edgeHits++;
      return hit;
    }
    this.stats.edgeMisses++;
    const types = adding ? [...from.types, type] : from.types.filter((t) => t.id !== type.id);
    const to = this.table(types);
    if (!edge) {
      edge = {};
      from.edges.set(type.id, edge);
    }
    if (adding) edge.add = to;
    else edge.remove = to;
    let back = to.edges.get(type.id);
    if (!back) {
      back = {};
      to.edges.set(type.id, back);
    }
    if (adding) back.remove = from;
    else back.add = from;
    return to;
  }

  private move(entity: Entity, from: Table, row: number, to: Table): number {
    const next = to.push(entity);
    for (const col of to.columns) {
      const src = from.column.get(col.type.id);
      if (!src) continue;
      col.fields.forEach((f, i) => (f[next] = src.fields[i]?.[row] ?? 0));
      col.ticks[next] = src.ticks[row] ?? 0;
    }
    const moved = from.swapRemove(row);
    if (moved !== null) this.place(moved, from, row);
    this.place(entity, to, next);
    this.stats.moves++;
    return next;
  }

  insert(entity: Entity, parts: readonly Part[], tick: number): void {
    const table = this.table(parts.map((p) => p[0]));
    const row = table.push(entity);
    for (const [type, values] of parts) this.write(table, row, type, values, tick);
    this.place(entity, table, row);
  }

  delete(entity: Entity): void {
    const { table, row } = this.at(entity);
    const moved = table.swapRemove(row);
    if (moved !== null) this.place(moved, table, row);
    const index = indexOf(entity);
    this.tableOf[index] = -1;
    this.rowOf[index] = -1;
  }

  add(entity: Entity, type: ComponentType, values: Values | undefined, tick: number): void {
    const { table, row } = this.at(entity);
    if (table.has.has(type.id)) {
      this.write(table, row, type, values, tick);
      return;
    }
    const to = this.edge(table, type, true);
    const next = this.move(entity, table, row, to);
    this.write(to, next, type, values, tick);
  }

  remove(entity: Entity, type: ComponentType): void {
    const { table, row } = this.at(entity);
    if (!table.has.has(type.id)) return;
    this.move(entity, table, row, this.edge(table, type, false));
  }

  has(entity: Entity, type: ComponentType): boolean {
    return this.locate(entity)?.table.has.has(type.id) ?? false;
  }

  get(entity: Entity, type: ComponentType, field: string): number {
    const { table, row } = this.at(entity);
    const col = table.column.get(type.id);
    if (!col) throw new Error(`Entity has no ${type.name}`);
    return col.fields[type.field[field] ?? -1]?.[row] ?? 0;
  }

  set(entity: Entity, type: ComponentType, field: string, value: number, tick: number): void {
    const { table, row } = this.at(entity);
    const col = table.column.get(type.id);
    const values = col?.fields[type.field[field] ?? -1];
    if (!col || !values) throw new Error(`Entity has no ${type.name}.${field}`);
    values[row] = value;
    col.ticks[row] = tick;
  }

  tickOf(entity: Entity, type: ComponentType): number {
    const { table, row } = this.at(entity);
    return table.column.get(type.id)?.ticks[row] ?? 0;
  }

  stamp(entity: Entity, type: ComponentType, tick: number): void {
    const { table, row } = this.at(entity);
    const col = table.column.get(type.id);
    if (col) col.ticks[row] = tick;
  }

  typesOf(entity: Entity): ComponentType[] {
    return [...this.at(entity).table.types];
  }

  each(query: Query, options: IterOptions, visit: (cursor: Cursor) => void): void {
    checkQuery(query);
    const cursor = new TableCursor(options);
    const changed = query.changed ?? [];
    const trace = options.trace;
    for (const table of this.matching(query)) {
      trace?.tables.add(table.id);
      const length = table.length;
      if (length === 0) continue;
      const ticks = changed.map((c) => table.column.get(c.id)?.ticks ?? new Float64Array(0));
      cursor.table = table;
      for (let row = 0; row < length; row++) {
        const entity = table.entities[row] ?? 0;
        if (ticks.length && !ticks.every((t) => (t[row] ?? 0) > options.since)) {
          for (const c of changed) trace?.mark(c.id, entity, SKIP);
          continue;
        }
        cursor.row = row;
        cursor.entity = entity;
        trace?.mark(ENTITY_LANE, entity, VISIT);
        visit(cursor);
      }
    }
  }
}
