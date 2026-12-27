import type { ComponentType, Part, Values } from "./component.ts";
import type { Entity } from "./entity.ts";
import type { Touches } from "./trace.ts";

export type StorageKind = "archetype" | "sparse";

export interface Query {
  readonly all: readonly ComponentType[];
  readonly none?: readonly ComponentType[];
  readonly changed?: readonly ComponentType[];
}

export interface IterOptions {
  readonly since: number;
  readonly tick: number;
  readonly trace: Touches | null;
  readonly reads: ReadonlySet<number> | null;
  readonly writes: ReadonlySet<number> | null;
}

export interface Cursor {
  readonly entity: Entity;
  get(type: ComponentType, field: string): number;
  set(type: ComponentType, field: string, value: number): void;
}

export interface Storage {
  readonly kind: StorageKind;
  fork(): Storage;
  insert(entity: Entity, parts: readonly Part[], tick: number): void;
  delete(entity: Entity): void;
  add(entity: Entity, type: ComponentType, values: Values | undefined, tick: number): void;
  remove(entity: Entity, type: ComponentType): void;
  has(entity: Entity, type: ComponentType): boolean;
  get(entity: Entity, type: ComponentType, field: string): number;
  set(entity: Entity, type: ComponentType, field: string, value: number, tick: number): void;
  tickOf(entity: Entity, type: ComponentType): number;
  stamp(entity: Entity, type: ComponentType, tick: number): void;
  typesOf(entity: Entity): ComponentType[];
  each(query: Query, options: IterOptions, visit: (cursor: Cursor) => void): void;
}

export class AccessError extends Error {}

export function checkQuery(query: Query): void {
  if (query.all.length === 0) throw new Error("A query needs at least one required component");
  for (const c of query.changed ?? []) {
    if (c.tag) throw new Error(`${c.name} is a tag and has no change ticks`);
    if (!query.all.includes(c)) throw new Error(`${c.name} must be required to filter on changes`);
  }
}

export function queryKey(query: Query): string {
  const all = query.all.map((c) => c.id).sort((a, b) => a - b);
  const none = (query.none ?? []).map((c) => c.id).sort((a, b) => a - b);
  return `${all.join(",")}|${none.join(",")}`;
}

export function guardRead(options: IterOptions, type: ComponentType): void {
  if (options.reads && !options.reads.has(type.id) && !options.writes?.has(type.id)) {
    throw new AccessError(`${type.name} is read but not declared`);
  }
}

export function guardWrite(options: IterOptions, type: ComponentType): void {
  if (options.writes && !options.writes.has(type.id)) throw new AccessError(`${type.name} is written but not declared as a write`);
}

export function grow(array: Float64Array, capacity: number): Float64Array {
  const next = new Float64Array(capacity);
  next.set(array);
  return next;
}
