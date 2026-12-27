import { hashKey, type QueryClient } from "@tanstack/react-query";

export type QueryId = "orders" | "user";

export interface QueryDef {
  readonly id: QueryId;
  readonly key: readonly unknown[];
  readonly label: string;
  readonly parts: readonly [string, string];
}

export interface Payload {
  readonly version: number;
}

export const QUERIES: readonly QueryDef[] = [
  { id: "orders", key: ["orders"], label: "['orders']", parts: ["OrderList", "OrderBadge"] },
  { id: "user", key: ["user", 7], label: "['user', 7]", parts: ["Avatar", "Settings"] },
];

export const FETCH_MS = 900;

export type Fetchers = Readonly<Record<QueryId, () => Promise<Payload>>>;

export function createFetchers(): Fetchers {
  const served: Record<QueryId, number> = { orders: 0, user: 0 };
  const serve = (id: QueryId) => (): Promise<Payload> =>
    new Promise((resolve) => {
      window.setTimeout(() => {
        served[id] += 1;
        resolve({ version: served[id] });
      }, FETCH_MS);
    });
  return { orders: serve("orders"), user: serve("user") };
}

export function defByHash(queryHash: string): QueryDef | undefined {
  return QUERIES.find((def) => hashKey(def.key) === queryHash);
}

export type FetchState = "idle" | "fetching" | "paused";

export interface Watcher {
  readonly name: string;
  readonly stale: boolean;
}

export interface Snap {
  readonly exists: boolean;
  readonly hasData: boolean;
  readonly stale: boolean;
  readonly fetch: FetchState;
  readonly observers: number;
  readonly invalidated: boolean;
  readonly gcTime: number;
  readonly updatedAt: number;
  readonly version: number | null;
  readonly watching: readonly Watcher[];
}

const ABSENT: Snap = {
  exists: false,
  hasData: false,
  stale: true,
  fetch: "idle",
  observers: 0,
  invalidated: false,
  gcTime: 0,
  updatedAt: 0,
  version: null,
  watching: [],
};

export function readSnap(client: QueryClient, def: QueryDef, staleTime: number): Snap {
  const query = client.getQueryCache().find<Payload>({ queryKey: def.key, exact: true });
  if (!query) return ABSENT;
  return {
    exists: true,
    hasData: query.state.data !== undefined,
    stale: query.isStaleByTime(staleTime),
    fetch: query.state.fetchStatus,
    observers: query.getObserversCount(),
    invalidated: query.state.isInvalidated,
    gcTime: query.gcTime,
    updatedAt: query.state.dataUpdatedAt,
    version: query.state.data?.version ?? null,
    watching: query.observers.map((o) => ({ name: String(o.options.meta?.["part"]), stale: o.getCurrentResult().isStale })),
  };
}

export type Phase = "fresh" | "stale" | "fetching" | "paused" | "inactive" | "removed" | "absent";

export function phaseOf(snap: Snap, seen: boolean): Phase {
  if (!snap.exists) return seen ? "removed" : "absent";
  if (snap.fetch !== "idle") return snap.fetch;
  if (snap.observers === 0) return "inactive";
  return snap.stale ? "stale" : "fresh";
}
