import type { ComponentType, Part, Values } from "./component.ts";
import type { Entity } from "./entity.ts";
import type { World } from "./world.ts";

export type Command =
  | { readonly kind: "spawn"; readonly entity: Entity; readonly parts: readonly Part[] }
  | { readonly kind: "despawn"; readonly entity: Entity }
  | { readonly kind: "add"; readonly entity: Entity; readonly type: ComponentType; readonly values?: Values | undefined }
  | { readonly kind: "remove"; readonly entity: Entity; readonly type: ComponentType };

export interface Applied {
  applied: number;
  skipped: number;
}

export interface Recorded {
  readonly system: string;
  readonly command: Command;
  readonly by: Entity | null;
}

export function applyCommand(world: World, c: Command): boolean {
  if (c.kind === "spawn") return world.place(c.entity, c.parts);
  if (c.kind === "despawn") return world.despawn(c.entity);
  if (c.kind === "add") return world.add(c.entity, c.type, c.values);
  return world.remove(c.entity, c.type);
}

export class Commands {
  readonly world: World;
  list: Command[] = [];
  by: (Entity | null)[] = [];
  origin: Entity | null = null;

  constructor(world: World) {
    this.world = world;
  }

  private push(command: Command): void {
    this.list.push(command);
    this.by.push(this.origin);
  }

  spawn(parts: readonly Part[]): Entity {
    const entity = this.world.reserve();
    this.push({ kind: "spawn", entity, parts: parts.map(([t, v]) => [t, v ? { ...v } : undefined] as const) });
    return entity;
  }

  despawn(entity: Entity): void {
    this.push({ kind: "despawn", entity });
  }

  add(entity: Entity, type: ComponentType, values?: Values): void {
    this.push({ kind: "add", entity, type, values: values ? { ...values } : undefined });
  }

  remove(entity: Entity, type: ComponentType): void {
    this.push({ kind: "remove", entity, type });
  }

  get length(): number {
    return this.list.length;
  }

  take(system: string): Recorded[] {
    const { list, by } = this;
    this.list = [];
    this.by = [];
    return list.map((command, i) => ({ system, command, by: by[i] ?? null }));
  }

  apply(into: Applied = { applied: 0, skipped: 0 }): Applied {
    for (const { command } of this.take("")) {
      if (applyCommand(this.world, command)) into.applied++;
      else into.skipped++;
    }
    return into;
  }
}
