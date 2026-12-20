export interface ComponentType {
  readonly id: number;
  readonly name: string;
  readonly fields: readonly string[];
  readonly tag: boolean;
  readonly field: Readonly<Record<string, number>>;
}

export type Values = Readonly<Record<string, number>>;

export type Part = readonly [ComponentType, Values?];

export function defineComponents<const T extends Record<string, readonly string[]>>(defs: T): { readonly [K in keyof T]: ComponentType } {
  const out: Record<string, ComponentType> = {};
  let id = 0;
  for (const [name, fields] of Object.entries(defs)) {
    const field: Record<string, number> = {};
    fields.forEach((f, i) => (field[f] = i));
    out[name] = { id: id++, name, fields, tag: fields.length === 0, field };
  }
  return out as { readonly [K in keyof T]: ComponentType };
}

export function fieldIndex(type: ComponentType, name: string): number {
  const at = type.field[name];
  if (at === undefined) throw new Error(`${type.name} has no field ${name}`);
  return at;
}

export function sortTypes(types: Iterable<ComponentType>): ComponentType[] {
  const seen = new Map<number, ComponentType>();
  for (const t of types) seen.set(t.id, t);
  return [...seen.values()].sort((a, b) => a.id - b.id);
}

export function keyOf(types: readonly ComponentType[]): string {
  return types.map((t) => t.id).join(",");
}
