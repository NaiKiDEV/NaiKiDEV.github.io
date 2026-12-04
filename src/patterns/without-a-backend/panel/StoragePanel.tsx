import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { get } from "idb-keyval";
import type { PersistedClient } from "@tanstack/react-query-persist-client";
import { BUSTER, CACHE_KEY, FAMILIES, familyOf, type FamilyRule } from "../example/app/providers";
import { CLIMATE_STALE_MS, FORECAST_STALE_MS } from "../example/hooks/keys";
import { demoSnapshot, memoryEntries, readStored, sizeOf, subscribeDemo, type DroppedEntry, type MemoryEntry, type RestoreRecord } from "../preview/demo";
import "./panel.css";

type State = "fresh" | "stale" | "expired" | "dropped" | "memory";

interface Entry {
  readonly id: string;
  readonly key: readonly unknown[];
  readonly age: number;
  readonly size: number | null;
  readonly state: State;
  readonly stored: boolean;
}

interface Snapshot {
  readonly raw: string | undefined;
  readonly client: PersistedClient | null;
  readonly memory: readonly MemoryEntry[];
}

const POLL_MS = 400;
const TICK_MS = 1000;
const STALE: Readonly<Record<string, number>> = { forecasts: FORECAST_STALE_MS, climate: CLIMATE_STALE_MS };
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function span(ms: number): string {
  if (!Number.isFinite(ms)) return "never";
  if (ms < MINUTE) return `${Math.max(0, Math.floor(ms / 1000))} s`;
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)} h`;
  return `${Math.floor(ms / DAY)} d`;
}

function bytes(n: number): string {
  return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} kB`;
}

function stateOf(family: string, rule: FamilyRule, age: number): State {
  if (age > rule.restoreMaxAge) return "expired";
  return age >= (STALE[family] ?? 0) ? "stale" : "fresh";
}

function useStored(): Snapshot {
  const [snapshot, setSnapshot] = useState<Snapshot>({ raw: undefined, client: null, memory: [] });
  useEffect(() => {
    let alive = true;
    let last: string | null = null;
    async function poll(): Promise<void> {
      const raw = await get<string>(CACHE_KEY).catch(() => undefined);
      const memory = memoryEntries();
      const seen = `${raw ?? ""}|${memory.map((m) => `${m.hash}:${m.updatedAt}`).join(",")}`;
      if (!alive || seen === last) return;
      last = seen;
      setSnapshot({ raw, client: readStored(raw), memory });
    }
    void poll();
    const timer = window.setInterval(() => void poll(), POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);
  return snapshot;
}

function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function entriesFor(family: string, rule: FamilyRule, { client, memory }: Snapshot, restore: RestoreRecord | null, now: number): Entry[] {
  const stored = (client?.clientState.queries ?? [])
    .filter((q) => familyOf(q) === family)
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
    .map((q) => {
      const id = `${q.queryHash}:${q.state.dataUpdatedAt}`;
      const gone = restore?.dropped.find((d) => d.hash === q.queryHash && d.updatedAt === q.state.dataUpdatedAt);
      if (gone) return { id, key: q.queryKey, age: gone.age, size: sizeOf(q), state: "dropped" as State, stored: true };
      const age = now - q.state.dataUpdatedAt;
      return { id, key: q.queryKey, age, size: sizeOf(q), state: stateOf(family, rule, age), stored: true };
    });
  const live = new Set(stored.filter((e) => e.state !== "dropped").map((e) => keyText(e.key)));
  const present = new Set(stored.map((e) => keyText(e.key)));
  const unsaved = memory
    .filter((m) => familyOf({ queryKey: m.key }) === family && !live.has(keyText(m.key)))
    .map((m) => ({ id: `memory:${m.hash}:${m.updatedAt}`, key: m.key, age: now - m.updatedAt, size: null, state: "memory" as const, stored: false }));
  unsaved.forEach((m) => present.add(keyText(m.key)));
  const dropped = (restore?.dropped ?? [])
    .filter((d: DroppedEntry) => d.family === family && !present.has(keyText(d.key)))
    .map((d) => ({ id: `dropped:${d.hash}`, key: d.key, age: d.age, size: d.size, state: "dropped" as const, stored: false }));
  return [...stored, ...unsaved, ...dropped];
}

const STATE_TEXT: Readonly<Record<State, string>> = { fresh: "Fresh", stale: "Stale", expired: "Expired", dropped: "Dropped", memory: "Not saved" };

function keyText(key: readonly unknown[]): string {
  return `[${key.map((part) => JSON.stringify(part)).join(", ")}]`;
}

function Track({ age, stale, limit }: { readonly age: number; readonly stale: number; readonly limit: number }) {
  const at = Math.min(Math.max(age / limit, 0), 1);
  const tick = Number.isFinite(stale) && stale < limit ? stale / limit : null;
  const style = { "--at": at, "--tick": tick ?? 0 } as CSSProperties;
  return (
    <span className={age > limit ? "sg-track is-over" : "sg-track"} style={style} aria-hidden="true">
      {tick !== null && <span className="sg-tick" />}
      <span className="sg-mark" />
    </span>
  );
}

function Row({ entry, stale, limit }: { readonly entry: Entry; readonly stale: number; readonly limit: number }) {
  return (
    <li className={`sg-row is-${entry.state}`}>
      <code className="sg-key">{keyText(entry.key)}</code>
      <Track age={entry.age} stale={stale} limit={limit} />
      <span className="sg-age">{span(entry.age)}</span>
      <span className="sg-size">{entry.size === null ? "" : bytes(entry.size)}</span>
      <span className="sg-state">{STATE_TEXT[entry.state]}</span>
    </li>
  );
}

function Family({ name, rule, entries }: { readonly name: string; readonly rule: FamilyRule; readonly entries: readonly Entry[] }) {
  const kept = entries.filter((e) => e.state !== "dropped" && e.state !== "memory").length;
  const stale = STALE[name] ?? 0;
  const staleText = Number.isFinite(stale) ? `stale after ${span(stale)}` : "never stale";
  return (
    <section className="sg-family" aria-label={name}>
      <header className="sg-family-head">
        <h3>{name}</h3>
        <p className="sg-rules">
          {staleText}, dropped after {span(rule.restoreMaxAge)}, keeps {rule.maxEntries}
        </p>
        <span className={kept >= rule.maxEntries ? "sg-count is-full" : "sg-count"}>
          {kept} of {rule.maxEntries}
        </span>
      </header>
      <ul className="sg-rows">
        {entries.map((entry) => (
          <Row key={entry.id} entry={entry} stale={stale} limit={rule.restoreMaxAge} />
        ))}
        {entries.length === 0 && <li className="sg-none">Nothing saved</li>}
      </ul>
    </section>
  );
}

function RestoreLine({ restore }: { readonly restore: RestoreRecord | null }) {
  const text = restore ? `${restore.skew > 0 ? `${span(restore.skew)} later` : "Now"}, ${restore.kept} kept, ${restore.dropped.length} dropped` : "Not reloaded yet";
  return (
    <footer className="sg-restore">
      <span className="sg-label">Last restore</span>
      <span className={restore && restore.dropped.length > 0 ? "is-dropped" : ""}>{text}</span>
    </footer>
  );
}

export default function StoragePanel() {
  const stored = useStored();
  const { raw, client } = stored;
  const demo = useSyncExternalStore(subscribeDemo, demoSnapshot);
  const now = useNow();
  const saved = client ? `Saved ${span(now - client.timestamp)} ago` : "Nothing saved";

  return (
    <div className={client ? "sg" : "sg is-empty"}>
      <header className="sg-head">
        <p className="sg-where">
          <span className="sg-label">IndexedDB</span>
          <code>{CACHE_KEY}</code>
        </p>
        <p className="sg-meta">
          <span key={client?.timestamp ?? 0} className="sg-saved">
            {saved}
          </span>
          <span>{raw ? bytes(new Blob([raw]).size) : "0 B"}</span>
          <span>
            buster <code>{client?.buster ?? BUSTER}</code>
          </span>
        </p>
      </header>
      <div className="sg-body">
        {[...FAMILIES].map(([name, rule]) => (
          <Family key={name} name={name} rule={rule} entries={entriesFor(name, rule, stored, demo.restore, now)} />
        ))}
      </div>
      <RestoreLine restore={demo.restore} />
    </div>
  );
}
