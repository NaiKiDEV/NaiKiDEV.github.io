import { DAY, type Order } from "./orders.ts";
import { SUFFIXES, hashOf, suffixOf, type Shard, type Store } from "./store.ts";

export type Request =
  | { readonly kind: "customer"; readonly customer: number }
  | { readonly kind: "dates"; readonly from: number; readonly to: number }
  | { readonly kind: "id"; readonly id: number }
  | { readonly kind: "latest"; readonly limit: number }
  | { readonly kind: "transfer"; readonly order: Order; readonly to: number };

export type Reason = "key" | "suffixes" | "ranges" | "sorted" | "scattered" | "none";

export interface Route {
  readonly reason: Reason;
  readonly cells: readonly number[];
  readonly hash: number | null;
}

export interface Outcome {
  readonly route: Route;
  readonly asked: readonly number[];
  readonly read: ReadonlySet<number>;
  readonly returned: ReadonlySet<number>;
  readonly result: readonly Order[];
  readonly readBy: readonly number[];
  readonly returnedBy: readonly number[];
}

export function week(at: number): { from: number; to: number } {
  const from = Math.floor(at / DAY) * DAY;
  return { from, to: from + 7 * DAY };
}

function every(store: Store): number[] {
  return store.owners.map((_, i) => i);
}

export function routeTo(store: Store, request: Request): Route {
  const { key, placement } = store;
  if (request.kind === "customer" || request.kind === "transfer") {
    const customer = request.kind === "customer" ? request.customer : request.order.customer;
    if (key === "customer") {
      return { reason: "key", cells: [store.cellAt(customer)], hash: placement === "range" ? null : hashOf(key, customer) };
    }
    if (key === "split") {
      const base = customer * SUFFIXES;
      if (request.kind === "transfer") {
        const at = base + suffixOf(request.order);
        return { reason: "key", cells: [store.cellAt(at)], hash: placement === "range" ? null : hashOf(key, at) };
      }
      const cells = new Set(Array.from({ length: SUFFIXES }, (_, s) => store.cellAt(base + s)));
      return { reason: "suffixes", cells: [...cells].sort((a, b) => a - b), hash: null };
    }
  }
  if (request.kind === "dates" && key === "time") {
    if (placement !== "range") return { reason: "scattered", cells: every(store), hash: null };
    const first = store.cellAt(request.from);
    const last = store.cellAt(request.to - 1);
    return { reason: "ranges", cells: every(store).filter((c) => c >= first && c <= last), hash: null };
  }
  if (request.kind === "latest" && key === "time" && placement === "range") {
    const cells: number[] = [];
    let found = 0;
    for (let cell = store.owners.length - 1; cell >= 0 && found < request.limit; cell--) {
      cells.unshift(cell);
      found += store.shards[store.owners[cell]!]!.size;
    }
    return { reason: "sorted", cells, hash: null };
  }
  return { reason: "none", cells: every(store), hash: null };
}

function execute(shard: Shard, request: Request): Order[] {
  switch (request.kind) {
    case "customer":
      return shard.byCustomer(request.customer);
    case "dates":
      return shard.byTime(request.from, request.to);
    case "id":
      return shard.byId(request.id);
    case "latest":
      return shard.latest(request.limit);
    case "transfer":
      return shard.byId(request.order.id);
  }
}

function newestFirst(a: Order, b: Order): number {
  return b.time - a.time || b.seq - a.seq;
}

export function run(store: Store, request: Request): Outcome {
  const route = routeTo(store, request);
  const asked = new Set(route.cells.map((c) => store.owners[c]!));
  const readBy = store.shards.map(() => 0);
  const returnedBy = store.shards.map(() => 0);
  const from = new Map<number, number>();
  const parts: Order[] = [];
  for (const shard of asked) {
    const rows = execute(store.shards[shard]!, request);
    readBy[shard] = rows.length;
    for (const o of rows) {
      from.set(o.id, shard);
      parts.push(o);
    }
  }
  parts.sort(newestFirst);
  const result = request.kind === "latest" ? parts.slice(0, request.limit) : parts;
  for (const o of result) returnedBy[from.get(o.id)!]!++;
  return {
    route,
    asked: [...asked].sort((a, b) => a - b),
    read: new Set(from.keys()),
    returned: new Set(result.map((o) => o.id)),
    result,
    readBy,
    returnedBy,
  };
}
