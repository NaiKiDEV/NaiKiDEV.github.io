import type { ComponentType, Part, Values } from "./component.ts";
import type { Entity } from "./entity.ts";
import type { World } from "./world.ts";

export type Command =
  | { readonly kind: "spawn"; readonly entity: Entity; readonly parts: readonly Part[] }
  | { readonly kind: "despawn"; readonly entity: Entity }
  | { readonly kind: "add"; readonly entity: Entity; readonly type: ComponentType; readonly values?: Values }
  | { readonly kind: "remove"; readonly entity: Entity; readonly type: ComponentType };

export interface Applied {
  applied: number;
  skipped: number;
}

export class Commands {
  readonly world: World;
  list: Command[] = [];

  constructor(world: World) {
    this.world = world;
  }

  spawn(parts: readonly Part[]): Entity {
    const entity = this.world.reserve();
    this.list.push({ kind: "spawn", entity, parts: parts.map(([t, v]) => [t, v ? { ...v } : undefined] as const) });
    return entity;
  }

  despawn(entity: Entity): void {
    this.list.push({ kind: "despawn", entity });
  }

  add(entity: Entity, type: ComponentType, values?: Values): void {
    this.list.push({ kind: "add", entity, type, values: values ? { ...values } : undefined });
  }

  remove(entity: Entity, type: ComponentType): void {
    this.list.push({ kind: "remove", entity, type });
  }

  get length(): number {
    return this.list.length;
  }

  apply(into: Applied = { applied: 0, skipped: 0 }): Applied {
    const list = this.list;
    this.list = [];
    for (const c of list) {
      const done =
        c.kind === "spawn"
          ? this.world.place(c.entity, c.parts)
          : c.kind === "despawn"
            ? this.world.despawn(c.entity)
            : c.kind === "add"
              ? this.world.add(c.entity, c.type, c.values)
              : this.world.remove(c.entity, c.type);
      if (done) into.applied++;
      else into.skipped++;
    }
    return into;
  }
}
