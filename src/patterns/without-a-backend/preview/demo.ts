import { onlineManager, type QueryClient } from "@tanstack/react-query";
import type { PersistedClient } from "@tanstack/react-query-persist-client";
import { del, get } from "idb-keyval";
import { BUSTER, CACHE_KEY, FAMILIES, familyOf, pruneClient } from "../example/app/providers";

export type DropReason = "age" | "cap" | "buster";

export interface DroppedEntry {
  readonly hash: string;
  readonly key: readonly unknown[];
  readonly family: string;
  readonly updatedAt: number;
  readonly age: number;
  readonly size: number;
  readonly reason: DropReason;
}

export interface RestoreRecord {
  readonly skew: number;
  readonly stored: number;
  readonly kept: number;
  readonly dropped: readonly DroppedEntry[];
}

export interface DemoSnapshot {
  readonly online: boolean;
  readonly open: boolean;
  readonly mount: number;
  readonly opening: number;
  readonly restore: RestoreRecord | null;
}

interface Registry {
  snapshot: DemoSnapshot;
  listeners: Set<() => void>;
  skew: number;
  ticket: number;
  started: boolean;
  client: QueryClient | null;
  pending: number;
}

export const LATER_MS = 8 * 3_600_000;
const CLOSE_MS = 520;
const KEY = Symbol.for("naikidev.without-a-backend.demo");

function registry(): Registry {
  const host = globalThis as typeof globalThis & { [KEY]?: Registry };
  host[KEY] ??= {
    snapshot: { online: true, open: false, mount: 0, opening: 0, restore: null },
    listeners: new Set(),
    skew: 0,
    ticket: 0,
    started: false,
    client: null,
    pending: 0,
  };
  return host[KEY];
}

function publish(patch: Partial<DemoSnapshot>): void {
  const r = registry();
  r.snapshot = { ...r.snapshot, ...patch };
  r.listeners.forEach((listener) => listener());
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function sizeOf(value: unknown): number {
  return new Blob([JSON.stringify(value)]).size;
}

export function readStored(raw: string | undefined): PersistedClient | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PersistedClient;
  } catch {
    return null;
  }
}

function reasonFor(query: PersistedClient["clientState"]["queries"][number], at: number): DropReason {
  const rule = FAMILIES.get(familyOf(query));
  return rule && at - query.state.dataUpdatedAt <= rule.restoreMaxAge ? "cap" : "age";
}

async function inspect(skew: number): Promise<RestoreRecord> {
  const stored = readStored(await get<string>(CACHE_KEY));
  if (!stored) return { skew, stored: 0, kept: 0, dropped: [] };
  const at = Date.now() + skew;
  const queries = stored.clientState.queries;
  const busted = stored.buster !== BUSTER;
  const kept = busted ? new Set<string>() : new Set(pruneClient(stored, at).clientState.queries.map((q) => q.queryHash));
  const dropped = queries
    .filter((q) => !kept.has(q.queryHash))
    .map((q) => ({
      hash: q.queryHash,
      key: q.queryKey,
      family: familyOf(q),
      updatedAt: q.state.dataUpdatedAt,
      age: at - q.state.dataUpdatedAt,
      size: sizeOf(q),
      reason: busted ? ("buster" as const) : reasonFor(q, at),
    }));
  return { skew, stored: queries.length, kept: kept.size, dropped };
}

export function demoSnapshot(): DemoSnapshot {
  return registry().snapshot;
}

export function subscribeDemo(listener: () => void): () => void {
  const { listeners } = registry();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clock(): number {
  return Date.now() + registry().skew;
}

export function restoreDone(): void {
  registry().skew = 0;
}

export function setOnline(online: boolean): void {
  onlineManager.setOnline(online);
  if (registry().snapshot.online !== online) publish({ online });
}

export async function reopen(options: { readonly skew?: number; readonly wipe?: boolean } = {}): Promise<void> {
  const r = registry();
  const ticket = ++r.ticket;
  const wasOpen = r.snapshot.open;
  publish({ open: false, opening: options.skew ?? 0 });
  if (wasOpen) await sleep(CLOSE_MS);
  if (ticket !== r.ticket) return;
  if (options.wipe) await del(CACHE_KEY);
  const restore = await inspect(options.skew ?? 0);
  if (ticket !== r.ticket) return;
  r.skew = options.skew ?? 0;
  publish({ open: true, mount: r.snapshot.mount + 1, restore });
}

export function startDemo(): void {
  const r = registry();
  if (r.started) return;
  r.started = true;
  onlineManager.setOnline(true);
  void reopen();
}

export function setClient(client: QueryClient | null): void {
  registry().client = client;
}

export interface MemoryEntry {
  readonly hash: string;
  readonly key: readonly unknown[];
  readonly updatedAt: number;
}

export function memoryEntries(): MemoryEntry[] {
  const client = registry().client;
  if (!client) return [];
  return client
    .getQueryCache()
    .getAll()
    .filter((q) => q.state.status === "success" && FAMILIES.has(familyOf(q)))
    .map((q) => ({ hash: q.queryHash, key: q.queryKey, updatedAt: q.state.dataUpdatedAt }));
}

export function requestStarted(): void {
  registry().pending += 1;
}

export function requestEnded(): void {
  registry().pending -= 1;
}

export function isIdle(): boolean {
  const r = registry();
  return r.snapshot.open && r.client !== null && r.pending === 0 && r.client.isFetching() === 0;
}
