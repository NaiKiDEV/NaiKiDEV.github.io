import type { ComponentType } from "./component.ts";
import type { Entity } from "./entity.ts";
import type { Effect } from "./effects.ts";
import type { Pen, Rect } from "./pen.ts";
import type { Ran, Runner, System } from "./schedule.ts";
import { ENTITY_LANE, SKIP } from "./trace.ts";
import { passed } from "./walk.ts";
import type { World } from "./world.ts";

export interface Shown {
  readonly system: System;
  readonly ran: Ran;
  readonly rows: number;
  readonly running: boolean;
}

export interface Paint {
  readonly runner: Runner;
  readonly now: number;
  readonly selected: Entity | null;
  readonly kept: Entity | null;
  readonly lost: { readonly x: number; readonly y: number } | null;
  readonly occupant: Entity | null;
  readonly hovered: Entity | null;
  readonly types: ReadonlySet<number>;
  readonly tokens: ReadonlySet<string>;
  readonly targets: ReadonlySet<Entity> | null;
  readonly shown: Shown | null;
  readonly active: ReadonlySet<string>;
  readonly fast: boolean;
  readonly narrow: boolean;
}

export interface View {
  rect: Rect;
  draw(pen: Pen, p: Paint): void;
  pick?(p: Paint, x: number, y: number): Entity | null;
  describe?(p: Paint, x: number, y: number): string;
  anchor?(p: Paint, e: Entity): Point | null;
  systemAt?(x: number, y: number): string | null;
  effect?(p: Paint, e: Effect, at: number, length: number): void;
  busy?(now: number): boolean;
  settle?(): void;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export type Lit = "passed" | "ahead" | "skipped" | "outside";

export function litBy(p: Paint, world: World, entity: Entity): Lit {
  const s = p.shown;
  if (!s) return "passed";
  const visited = s.ran.touches.flags(ENTITY_LANE, entity) > 0;
  const looked = visited || [...s.ran.touches.cells.values()].some((lane) => ((lane.get(entity) ?? 0) & SKIP) > 0);
  if (!looked) return "outside";
  if (s.running && !passed(world, s.ran.walks, entity, s.rows)) return "ahead";
  return visited ? "passed" : "skipped";
}

export function accessOf(system: System, type: ComponentType): "write" | "read" | null {
  if (system.writes.includes(type)) return "write";
  return system.reads.includes(type) ? "read" : null;
}

interface Flight extends Point {
  readonly start: number;
  readonly length: number;
}

export class Flights<K> {
  private readonly map = new Map<K, Flight>();

  send(key: K, from: Point, start: number, length: number): void {
    this.map.set(key, { x: from.x, y: from.y, start, length });
  }

  at(key: K, now: number): { from: Point; t: number } | null {
    if (!this.map.size) return null;
    const f = this.map.get(key);
    if (!f) return null;
    const t = (now - f.start) / f.length;
    if (t >= 1) {
      this.map.delete(key);
      return null;
    }
    return { from: f, t: Math.max(0, t) };
  }

  get size(): number {
    return this.map.size;
  }

  busy(now: number): boolean {
    for (const [key, f] of this.map) {
      if (now < f.start + f.length) return true;
      this.map.delete(key);
    }
    return false;
  }

  clear(): void {
    this.map.clear();
  }
}
