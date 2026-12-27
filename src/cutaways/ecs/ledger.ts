import { ArchetypeStorage } from "./archetype.ts";
import type { Command } from "./commands.ts";
import type { Runner } from "./schedule.ts";
import { SparseStorage } from "./sparse.ts";
import type { Storage } from "./storage.ts";
import { lookups } from "./walk.ts";
import type { World } from "./world.ts";

export interface Cost {
  readonly written: { readonly archetype: number; readonly sparse: number };
  readonly lookups: { readonly archetype: number; readonly sparse: number };
}

const NONE: Cost = { written: { archetype: 0, sparse: 0 }, lookups: { archetype: 0, sparse: 0 } };
const WINDOW = 30;

function writtenBy(storage: Storage): number {
  if (storage instanceof ArchetypeStorage) return storage.stats.written;
  return storage instanceof SparseStorage ? storage.written : 0;
}

export class Ledger {
  private readonly shadow: World;
  private readonly world: World;
  private readonly base: { live: number; shadow: number };
  private frames: Cost[] = [];
  private lookupsNow = 0;
  private pending = { archetype: 0, sparse: 0 };
  last: Cost = NONE;

  constructor(world: World) {
    this.world = world;
    this.shadow = world.convert(world.kind === "archetype" ? "sparse" : "archetype");
    this.base = { live: writtenBy(world.storage), shadow: writtenBy(this.shadow.storage) };
  }

  private get sparse(): SparseStorage {
    const s = this.world.storage instanceof SparseStorage ? this.world.storage : this.shadow.storage;
    if (!(s instanceof SparseStorage)) throw new Error("One of the two layouts is always sparse sets");
    return s;
  }

  systemRan(runner: Runner, name: string): void {
    for (const w of runner.ran.get(name)?.walks ?? []) this.lookupsNow += lookups(this.sparse, w.query);
  }

  applied(command: Command): Cost {
    const { storage } = this.shadow;
    const { tick } = this.world;
    const before = writtenBy(storage);
    const live = this.base.live;
    if (command.kind === "spawn") storage.insert(command.entity, command.parts, tick);
    else if (command.kind === "despawn") storage.delete(command.entity);
    else if (command.kind === "add") storage.add(command.entity, command.type, command.values, tick);
    else storage.remove(command.entity, command.type);
    const now = writtenBy(this.world.storage);
    this.base.live = now;
    const mine = now - live;
    const other = writtenBy(storage) - before;
    const cost: Cost = { written: this.world.kind === "archetype" ? { archetype: mine, sparse: other } : { archetype: other, sparse: mine }, lookups: NONE.lookups };
    if (command.kind === "add" || command.kind === "remove") this.pending = { archetype: this.pending.archetype + cost.written.archetype, sparse: this.pending.sparse + cost.written.sparse };
    return cost;
  }

  get current(): Cost {
    return { written: this.pending, lookups: { archetype: 0, sparse: this.lookupsNow } };
  }

  closeFrame(): void {
    this.last = this.current;
    this.frames.push(this.last);
    if (this.frames.length > WINDOW) this.frames.shift();
    this.pending = { archetype: 0, sparse: 0 };
    this.lookupsNow = 0;
  }

  average(): Cost {
    const n = Math.max(1, this.frames.length);
    const sum = (f: (c: Cost) => number): number => Math.round(this.frames.reduce((a, c) => a + f(c), 0) / n);
    return {
      written: { archetype: sum((c) => c.written.archetype), sparse: sum((c) => c.written.sparse) },
      lookups: { archetype: 0, sparse: sum((c) => c.lookups.sparse) },
    };
  }
}
