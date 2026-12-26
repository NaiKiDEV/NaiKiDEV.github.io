import { SPACE, murmur3 } from "../hashing/hash.ts";
import { CUSTOMERS, timeText, type Order } from "./orders.ts";

export type KeyId = "time" | "customer" | "split";
export type PlacementId = "range" | "modulo" | "logical";

export const KEYS: readonly KeyId[] = ["time", "customer", "split"];
export const PLACEMENTS: readonly PlacementId[] = ["range", "modulo", "logical"];
export const LOGICAL = 64;
export const SUFFIXES = 4;

export function suffixOf(order: Order): number {
  return order.id % SUFFIXES;
}

export function position(key: KeyId, order: Order): number {
  if (key === "time") return order.time;
  return key === "customer" ? order.customer : order.customer * SUFFIXES + suffixOf(order);
}

export function keyText(key: KeyId, at: number): string {
  if (key === "time") return timeText(at);
  if (key === "customer") return CUSTOMERS[at]!;
  return `${CUSTOMERS[Math.floor(at / SUFFIXES)]}/${at % SUFFIXES}`;
}

const hashes = new Map<string, number>();

export function hashOf(key: KeyId, at: number): number {
  const text = keyText(key, at);
  let h = hashes.get(text);
  if (h === undefined) {
    h = murmur3(text) % SPACE;
    hashes.set(text, h);
  }
  return h;
}

export class Shard {
  private readonly rows: Order[] = [];
  private readonly ids = new Map<number, Order>();
  private readonly customers = new Map<number, Order[]>();
  written = 0;

  get size(): number {
    return this.rows.length;
  }

  all(): readonly Order[] {
    return this.rows;
  }

  private static at(list: readonly Order[], time: number, seq: number): number {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const o = list[mid]!;
      if (o.time < time || (o.time === time && o.seq < seq)) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  insert(order: Order): void {
    this.rows.splice(Shard.at(this.rows, order.time, order.seq), 0, order);
    this.ids.set(order.id, order);
    const own = this.customers.get(order.customer) ?? [];
    own.splice(Shard.at(own, order.time, order.seq), 0, order);
    this.customers.set(order.customer, own);
  }

  remove(order: Order): void {
    this.rows.splice(Shard.at(this.rows, order.time, order.seq), 1);
    this.ids.delete(order.id);
    const own = this.customers.get(order.customer)!;
    own.splice(Shard.at(own, order.time, order.seq), 1);
  }

  byId(id: number): Order[] {
    const o = this.ids.get(id);
    return o ? [o] : [];
  }

  byCustomer(customer: number): Order[] {
    return [...(this.customers.get(customer) ?? [])];
  }

  byTime(from: number, to: number): Order[] {
    return this.rows.slice(Shard.at(this.rows, from, -1), Shard.at(this.rows, to, -1));
  }

  latest(limit: number): Order[] {
    return this.rows.slice(Math.max(0, this.rows.length - limit)).reverse();
  }
}


function largestFirst(load: readonly number[]): number[] {
  return load.map((_, i) => i).sort((a, b) => load[b]! - load[a]! || a - b);
}

export class Store {
  readonly key: KeyId;
  readonly placement: PlacementId;
  readonly shards: Shard[];
  bounds: number[] = [];
  owners: number[] = [];

  constructor(key: KeyId, placement: PlacementId, shards: number, rows: readonly Order[]) {
    this.key = key;
    this.placement = placement;
    this.shards = Array.from({ length: shards }, () => new Shard());
    if (placement === "range") {
      this.bounds = this.quantiles(rows, shards);
      this.owners = Array.from({ length: this.bounds.length + 1 }, (_, i) => i);
    } else if (placement === "modulo") {
      this.owners = this.shards.map((_, i) => i);
    } else {
      this.owners = Array.from({ length: LOGICAL }, (_, i) => Math.floor((i * shards) / LOGICAL));
    }
    for (const o of rows) this.shards[this.shardOf(o)]!.insert(o);
  }

  private quantiles(rows: readonly Order[], parts: number): number[] {
    const at = rows.map((o) => position(this.key, o)).sort((a, b) => a - b);
    const bounds: number[] = [];
    for (let i = 1; i < parts; i++) {
      const target = Math.round((i * at.length) / parts);
      const next = nearestBoundary(at, target);
      if (next !== null && next > (bounds[bounds.length - 1] ?? -1)) bounds.push(next);
    }
    return bounds;
  }

  cellAt(at: number): number {
    if (this.placement === "range") {
      let cell = 0;
      while (cell < this.bounds.length && at >= this.bounds[cell]!) cell++;
      return cell;
    }
    return hashOf(this.key, at) % (this.placement === "modulo" ? this.shards.length : LOGICAL);
  }

  cellOf(order: Order): number {
    return this.cellAt(position(this.key, order));
  }

  shardOf(order: Order): number {
    return this.owners[this.cellOf(order)]!;
  }

  write(order: Order): void {
    const shard = this.shards[this.shardOf(order)]!;
    shard.insert(order);
    shard.written++;
  }

  private settle(): Set<number> {
    const moved = new Set<number>();
    this.shards.forEach((shard, i) => {
      for (const o of [...shard.all()]) {
        const to = this.shardOf(o);
        if (to === i || moved.has(o.id)) continue;
        shard.remove(o);
        this.shards[to]!.insert(o);
        moved.add(o.id);
      }
    });
    return moved;
  }

  private cellLoad(): number[] {
    const load = this.owners.map(() => 0);
    for (const s of this.shards) for (const o of s.all()) load[this.cellOf(o)]!++;
    return load;
  }

  addShard(): Set<number> {
    const added = this.shards.length;
    const load = this.cellLoad();
    const total = load.reduce((a, b) => a + b, 0);
    if (this.placement === "range") this.splitRange(load, added);
    if (this.placement === "logical") this.fill(load, added, total / (added + 1));
    if (this.placement === "modulo") this.owners = Array.from({ length: added + 1 }, (_, i) => i);
    this.shards.push(new Shard());
    return this.settle();
  }

  private splitRange(load: readonly number[], added: number): void {
    for (const cell of largestFirst(load)) {
      const from = this.bounds[cell - 1] ?? -Infinity;
      const to = this.bounds[cell] ?? Infinity;
      const at: number[] = [];
      for (const s of this.shards) {
        for (const o of s.all()) {
          const p = position(this.key, o);
          if (p >= from && p < to) at.push(p);
        }
      }
      at.sort((a, b) => a - b);
      const middle = nearestBoundary(at, Math.round(at.length / 2));
      if (middle === null) continue;
      this.bounds.splice(cell, 0, middle);
      this.owners.splice(cell + 1, 0, added);
      return;
    }
  }

  private fill(load: readonly number[], added: number, target: number): void {
    const held = this.shards.map(() => 0);
    this.owners.forEach((o, slot) => (held[o]! += load[slot]!));
    let own = 0;
    for (;;) {
      let moved = false;
      for (const donor of largestFirst(held)) {
        const slots = this.owners
          .map((o, slot) => ({ o, slot, rows: load[slot]! }))
          .filter((s) => s.o === donor && s.rows > 0 && own + s.rows <= target && held[donor]! - s.rows >= own + s.rows)
          .sort((a, b) => b.rows - a.rows || a.slot - b.slot);
        const pick = slots[0];
        if (!pick) continue;
        this.owners[pick.slot] = added;
        held[donor]! -= pick.rows;
        own += pick.rows;
        moved = true;
        break;
      }
      if (!moved) return;
    }
  }

  removeShard(): Set<number> {
    const gone = this.shards.length - 1;
    if (this.placement === "range") {
      for (let cell = this.owners.indexOf(gone); cell >= 0; cell = this.owners.indexOf(gone)) {
        this.owners.splice(cell, 1);
        this.bounds.splice(cell === 0 ? 0 : cell - 1, 1);
      }
    } else if (this.placement === "modulo") {
      this.owners = Array.from({ length: gone }, (_, i) => i);
    } else {
      const load = this.cellLoad();
      const held = Array.from({ length: gone }, () => 0);
      this.owners.forEach((o, slot) => {
        if (o < gone) held[o]! += load[slot]!;
      });
      this.owners.forEach((o, slot) => {
        if (o !== gone) return;
        const to = held.indexOf(Math.min(...held));
        this.owners[slot] = to;
        held[to]! += load[slot]!;
      });
    }
    const leaving = this.shards[gone]!;
    const moved = new Set<number>();
    const rows = [...leaving.all()];
    this.shards.pop();
    const others = this.settle();
    for (const id of others) moved.add(id);
    for (const o of rows) {
      this.shards[this.shardOf(o)]!.insert(o);
      moved.add(o.id);
    }
    return moved;
  }

  replace(from: Order, to: Order): boolean {
    const a = this.shardOf(from);
    const b = this.shardOf(to);
    this.shards[a]!.remove(from);
    this.shards[b]!.insert(to);
    return a !== b;
  }
}

function nearestBoundary(sorted: readonly number[], target: number): number | null {
  let best: number | null = null;
  let distance = Infinity;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === sorted[i - 1]) continue;
    const d = Math.abs(i - target);
    if (d < distance) {
      distance = d;
      best = sorted[i]!;
    }
  }
  return best;
}
