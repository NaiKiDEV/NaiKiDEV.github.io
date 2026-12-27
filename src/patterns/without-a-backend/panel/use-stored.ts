import { useEffect, useState } from "react";
import { get } from "idb-keyval";
import type { PersistedClient } from "@tanstack/react-query-persist-client";
import { CACHE_KEY } from "../example/app/providers";
import { memoryEntries, readStored, subscribeDemo, type MemoryEntry } from "../preview/demo";

const POLL_MS = 400;
const TICK_MS = 1000;

export interface Stored {
  readonly raw: string | undefined;
  readonly client: PersistedClient | null;
  readonly memory: readonly MemoryEntry[];
}

export function useStored(): Stored {
  const [stored, setStored] = useState<Stored>({ raw: undefined, client: null, memory: [] });
  useEffect(() => {
    let alive = true;
    let last: string | null = null;
    async function poll(): Promise<void> {
      const raw = await get<string>(CACHE_KEY).catch(() => undefined);
      const memory = memoryEntries();
      const seen = `${raw ?? ""}|${memory.map((m) => `${m.hash}:${m.updatedAt}`).join(",")}`;
      if (!alive || seen === last) return;
      last = seen;
      setStored({ raw, client: readStored(raw), memory });
    }
    void poll();
    const timer = window.setInterval(() => void poll(), POLL_MS);
    const stop = subscribeDemo(() => void poll());
    return () => {
      alive = false;
      window.clearInterval(timer);
      stop();
    };
  }, []);
  return stored;
}

export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}
