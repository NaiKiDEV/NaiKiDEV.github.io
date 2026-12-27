import type { ComponentType } from "./component.ts";
import { Commands, applyCommand, type Applied, type Recorded } from "./commands.ts";
import { perform, type Effect } from "./effects.ts";
import type { Random } from "./random.ts";
import type { Cursor, Query } from "./storage.ts";
import { Touches } from "./trace.ts";
import { rowsWalked, walksOf, type Walk } from "./walk.ts";
import type { World } from "./world.ts";

export interface SystemContext {
  readonly world: World;
  readonly commands: Commands;
  readonly random: Random;
  readonly dt: number;
  readonly frame: number;
  query(query: Query, visit: (row: Cursor) => void): void;
}

export interface System {
  readonly name: string;
  readonly reads: readonly ComponentType[];
  readonly writes: readonly ComponentType[];
  readonly commands?: boolean;
  readonly sees?: readonly string[];
  run(ctx: SystemContext): void;
}

export type Step =
  | { readonly kind: "system"; readonly system: System; readonly batch: number }
  | { readonly kind: "sync"; readonly applies: readonly string[]; readonly last: boolean };

export interface Plan {
  readonly systems: readonly System[];
  readonly steps: readonly Step[];
  readonly batches: readonly (readonly System[])[];
}

export function conflictsOn(a: System, b: System): ComponentType[] {
  const out = new Map<number, ComponentType>();
  const touches = (s: System, c: ComponentType): boolean => s.reads.includes(c) || s.writes.includes(c);
  for (const c of a.writes) if (touches(b, c)) out.set(c.id, c);
  for (const c of b.writes) if (touches(a, c)) out.set(c.id, c);
  return [...out.values()].sort((x, y) => x.id - y.id);
}

export function conflicts(a: System, b: System): boolean {
  return conflictsOn(a, b).length > 0;
}

export function plan(systems: readonly System[], sees: Readonly<Record<string, readonly string[]>> = {}): Plan {
  const phase: number[] = [];
  const level: number[] = [];
  systems.forEach((s, i) => {
    const needs = sees[s.name] ?? s.sees ?? [];
    let p = 0;
    for (let j = 0; j < i; j++) {
      const t = systems[j];
      if (!t) continue;
      if (t.commands && needs.includes(t.name)) p = Math.max(p, (phase[j] ?? 0) + 1);
      if (conflicts(t, s)) p = Math.max(p, phase[j] ?? 0);
    }
    let l = 0;
    for (let j = 0; j < i; j++) {
      const t = systems[j];
      if (t && phase[j] === p && conflicts(t, s)) l = Math.max(l, (level[j] ?? 0) + 1);
    }
    phase[i] = p;
    level[i] = l;
  });
  const steps: Step[] = [];
  const batches: System[][] = [];
  const phases = systems.length ? Math.max(...phase) + 1 : 1;
  for (let p = 0; p < phases; p++) {
    const levels = Math.max(-1, ...systems.map((_, i) => (phase[i] === p ? (level[i] ?? 0) : -1))) + 1;
    const applies: string[] = [];
    for (let l = 0; l < levels; l++) {
      const batch = systems.filter((_, i) => phase[i] === p && level[i] === l);
      if (!batch.length) continue;
      batches.push(batch);
      for (const s of batch) {
        steps.push({ kind: "system", system: s, batch: batches.length - 1 });
        if (s.commands) applies.push(s.name);
      }
    }
    steps.push({ kind: "sync", applies, last: p === phases - 1 });
  }
  return { systems, steps, batches };
}

export interface Ran {
  readonly touches: Touches;
  readonly walks: readonly Walk[];
  readonly rows: number;
  readonly recorded: number;
  readonly frame: number;
  readonly since: number;
  readonly tick: number;
}

export interface Synced extends Applied {
  readonly frame: number;
}

export interface OpenSync {
  readonly step: Extract<Step, { kind: "sync" }>;
  readonly queue: readonly Recorded[];
  readonly gone: Set<number>;
  at: number;
}

export const INPUT = "Input";

export class Runner {
  world: World;
  readonly all: readonly System[];
  readonly random: Random;
  readonly dt: number;
  enabled: Set<string>;
  sees: Readonly<Record<string, readonly string[]>> = {};
  plan: Plan;
  cursor = 0;
  frame = 0;
  tracing = true;
  syncing: OpenSync | null = null;
  lastSync: OpenSync | null = null;
  readonly lastRun = new Map<string, number>();
  readonly buffers = new Map<string, Commands>();
  readonly ran = new Map<string, Ran>();
  readonly synced = new Map<number, Synced>();
  last: Step | null = null;

  constructor(world: World, systems: readonly System[], random: Random, dt: number) {
    this.world = world;
    this.all = systems;
    this.random = random;
    this.dt = dt;
    this.enabled = new Set(systems.map((s) => s.name));
    this.plan = plan(systems);
  }

  configure(enabled: Iterable<string>, sees: Readonly<Record<string, readonly string[]>> = {}): void {
    this.enabled = new Set(enabled);
    this.sees = sees;
    this.replan();
  }

  replan(): void {
    this.plan = plan(
      this.all.filter((s) => this.enabled.has(s.name)),
      this.sees,
    );
    this.cursor = 0;
  }

  fork(): Runner {
    if (this.syncing) throw new Error("Can't fork during a sync point");
    const next = new Runner(this.world.fork(), this.all, this.random.fork(), this.dt);
    next.enabled = new Set(this.enabled);
    next.sees = this.sees;
    next.plan = this.plan;
    next.cursor = this.cursor;
    next.frame = this.frame;
    next.last = this.last;
    next.tracing = this.tracing;
    for (const [name, tick] of this.lastRun) next.lastRun.set(name, tick);
    for (const [name, ran] of this.ran) next.ran.set(name, ran);
    for (const [name, b] of this.buffers) {
      const copy = next.buffer(name);
      copy.list = [...b.list];
      copy.by = [...b.by];
    }
    return next;
  }

  buffer(name: string): Commands {
    let b = this.buffers.get(name);
    if (!b || b.world !== this.world) {
      b = new Commands(this.world);
      this.buffers.set(name, b);
    }
    return b;
  }

  get next(): Step | null {
    return this.plan.steps[this.cursor] ?? null;
  }

  step(): Step | null {
    const step = this.plan.steps[this.cursor];
    if (!step) return null;
    if (step.kind === "system") {
      this.runSystem(step.system);
      this.finish(step);
    } else {
      this.openSync();
      while (this.syncing) this.applyNext();
    }
    return step;
  }

  stepFrame(): void {
    const start = this.frame;
    let guard = this.plan.steps.length + 1;
    while (this.frame === start && guard-- > 0) this.step();
  }

  run(frames: number): void {
    for (let i = 0; i < frames; i++) this.stepFrame();
  }

  private finish(step: Step): void {
    this.last = step;
    this.cursor++;
    if (this.cursor >= this.plan.steps.length) {
      this.cursor = 0;
      this.frame++;
    }
  }

  private runSystem(system: System): void {
    const world = this.world;
    world.tick++;
    const tick = world.tick;
    const since = this.lastRun.get(system.name) ?? 0;
    const touches = this.tracing ? new Touches() : null;
    const reads = new Set(system.reads.map((c) => c.id));
    const writes = new Set(system.writes.map((c) => c.id));
    const commands = this.buffer(system.name);
    const before = commands.length;
    const queries: Query[] = [];
    const ctx: SystemContext = {
      world,
      commands,
      random: this.random,
      dt: this.dt,
      frame: this.frame,
      query: (query, visit) => {
        queries.push(query);
        const seen = (row: Cursor): void => {
          commands.origin = row.entity;
          visit(row);
        };
        world.query(query, system.commands ? seen : visit, { since, tick, trace: touches, reads, writes });
        commands.origin = null;
      },
    };
    system.run(ctx);
    this.lastRun.set(system.name, tick);
    if (!touches) return;
    const walks = walksOf(world, queries);
    this.ran.set(system.name, { touches, walks, rows: rowsWalked(walks), recorded: commands.length - before, frame: this.frame, since, tick });
  }

  pendingFor(step: Extract<Step, { kind: "sync" }>): Recorded[] {
    const names = step.last ? [INPUT, ...step.applies] : step.applies;
    return names.flatMap((name) => {
      const b = this.buffers.get(name);
      return b ? b.list.map((command, i) => ({ system: name, command, by: b.by[i] ?? null })) : [];
    });
  }

  openSync(): OpenSync {
    const step = this.next;
    if (this.syncing) return this.syncing;
    if (step?.kind !== "sync") throw new Error("The next step is not a sync point");
    this.world.tick++;
    const names = step.last ? [INPUT, ...step.applies] : step.applies;
    const queue = names.flatMap((name) => this.buffers.get(name)?.take(name) ?? []);
    const open: OpenSync = { step, queue, gone: new Set(), at: 0 };
    this.syncing = open;
    if (!queue.length) this.closeSync(open);
    return open;
  }

  applyNext(): Effect | null {
    const open = this.syncing;
    if (!open) return null;
    const recorded = open.queue[open.at];
    if (!recorded) {
      this.closeSync(open);
      return null;
    }
    const effect = this.tracing ? perform(this.world, recorded) : { ...recorded, done: applyCommand(this.world, recorded.command), shifts: [] };
    if (!effect.done) open.gone.add(open.at);
    open.at++;
    if (open.at >= open.queue.length) this.closeSync(open);
    return effect;
  }

  private closeSync(open: OpenSync): void {
    this.synced.set(this.cursor, { applied: open.at - open.gone.size, skipped: open.gone.size, frame: this.frame });
    this.syncing = null;
    this.lastSync = open;
    this.finish(open.step);
  }

  swapWorld(world: World): void {
    this.world = world;
    for (const [name, old] of this.buffers) {
      const next = new Commands(world);
      next.list = old.list;
      next.by = old.by;
      this.buffers.set(name, next);
    }
  }
}
