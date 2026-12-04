import { useState, type ReactNode } from "react";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider, type PersistedClient, type Persister } from "@tanstack/react-query-persist-client";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { del, get, set } from "idb-keyval";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const CACHE_KEY = "sunny-places-query-cache";
export const BUSTER = "v3";

export interface FamilyRule {
  readonly restoreMaxAge: number;
  readonly maxEntries: number;
}

export const FAMILIES: ReadonlyMap<string, FamilyRule> = new Map([
  ["forecasts", { restoreMaxAge: 6 * HOUR, maxEntries: 3 }],
  ["climate", { restoreMaxAge: 365 * DAY, maxEntries: 8 }],
]);

type Stored = PersistedClient["clientState"]["queries"][number];

export function familyOf(query: { readonly queryKey: readonly unknown[] }): string {
  return typeof query.queryKey[0] === "string" ? query.queryKey[0] : "";
}

export function pruneClient(client: PersistedClient, now: number): PersistedClient {
  const young = client.clientState.queries.filter((query) => {
    const rule = FAMILIES.get(familyOf(query));
    return rule !== undefined && now - query.state.dataUpdatedAt <= rule.restoreMaxAge;
  });
  const kept = new Set<Stored>();
  for (const [family, rule] of FAMILIES) {
    young
      .filter((query) => familyOf(query) === family)
      .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
      .slice(0, rule.maxEntries)
      .forEach((query) => kept.add(query));
  }
  return { ...client, clientState: { ...client.clientState, queries: young.filter((query) => kept.has(query)) } };
}

export function createPersister(now: () => number = Date.now): Persister {
  const storage = createAsyncStoragePersister({
    key: CACHE_KEY,
    storage: {
      getItem: async (key) => (await get<string>(key)) ?? null,
      setItem: (key, value) => set(key, value),
      removeItem: (key) => del(key),
    },
  });
  return {
    persistClient: (client) => storage.persistClient(pruneClient(client, now())),
    restoreClient: async () => {
      const client = await storage.restoreClient();
      return client && pruneClient(client, now());
    },
    removeClient: () => storage.removeClient(),
  };
}

function createQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: 1 } } });
}

interface AppProvidersProps {
  readonly children: ReactNode;
  readonly now?: () => number;
}

export function AppProviders({ children, now }: AppProvidersProps) {
  const [client] = useState(createQueryClient);
  const [persister] = useState(() => createPersister(now));
  return (
    <PersistQueryClientProvider
      client={client}
      persistOptions={{
        persister,
        maxAge: Infinity,
        buster: BUSTER,
        dehydrateOptions: { shouldDehydrateQuery: (query) => query.state.status === "success" && FAMILIES.has(familyOf(query)) },
      }}
    >
      {children}
    </PersistQueryClientProvider>
  );
}
