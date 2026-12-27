import type { QueryCacheNotifyEvent, QueryClient } from "@tanstack/react-query";
import { emitHit } from "../../kit/hits";
import { onRemoved, onWentStale, type Decision } from "./decide";
import { defByHash, QUERIES, readSnap, type QueryId, type Snap } from "./queries";

export const WINDOW_MS = 30_000;
const KEEP_MS = WINDOW_MS + 2_000;
const LOG_KEEP = 12;

export type MarkKind = "fetch" | "invalidate" | "removed" | "focus" | "blur" | "online" | "offline";

export interface Mark {
  readonly t: number;
  readonly kind: MarkKind;
  readonly query: QueryId | null;
}

export interface Sample {
  readonly t: number;
  readonly staleTime: number;
  readonly snaps: Readonly<Record<QueryId, Snap>>;
}

export interface Entry extends Decision {
  readonly id: number;
  readonly t: number;
  readonly query: QueryId | null;
}

export class Recorder {
  readonly t0 = Date.now();
  samples: readonly Sample[] = [];
  marks: readonly Mark[] = [];
  entries: readonly Entry[] = [];
  seen: ReadonlySet<QueryId> = new Set();
  #busy: Readonly<Partial<Record<QueryId, number>>> = {};
  #version = 0;
  #listeners = new Set<() => void>();
  #seq = 0;
  #shown = true;

  constructor(
    readonly client: QueryClient,
    readonly staleTime: () => number,
  ) {}

  start(every: number): () => void {
    const unsubscribe = this.client.getQueryCache().subscribe((event) => this.#onCache(event));
    this.sample();
    const timer = window.setInterval(() => this.sample(), every);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getVersion = (): number => this.#version;

  show(shown: boolean): void {
    this.#shown = shown;
    if (shown) this.#bump();
  }

  snap(id: QueryId): Snap {
    const def = QUERIES.find((d) => d.id === id);
    if (!def) throw new Error(`Unknown query ${id}`);
    return readSnap(this.client, def, this.staleTime());
  }

  snaps(): Record<QueryId, Snap> {
    return { orders: this.snap("orders"), user: this.snap("user") };
  }

  sample(): void {
    const t = Date.now();
    const staleTime = this.staleTime();
    const snaps = this.snaps();
    const prev = this.samples[this.samples.length - 1];
    for (const def of QUERIES) {
      const now = snaps[def.id];
      if (now.exists && (now.observers > 0 || now.fetch !== "idle")) this.#busy = { ...this.#busy, [def.id]: t };
      if (now.exists && !this.seen.has(def.id)) this.seen = new Set([...this.seen, def.id]);
      const before = prev?.snaps[def.id];
      const wentStale =
        prev !== undefined &&
        before !== undefined &&
        prev.staleTime === staleTime &&
        before.hasData &&
        !before.stale &&
        now.stale &&
        now.hasData &&
        now.observers > 0 &&
        now.fetch === "idle" &&
        !now.invalidated;
      if (wentStale) this.log(def.id, onWentStale());
    }
    this.samples = [...this.samples.filter((s) => s.t >= t - KEEP_MS), { t, staleTime, snaps }];
    if (this.#shown) this.#bump();
  }

  mark(kind: MarkKind, query: QueryId | null): void {
    const t = Date.now();
    this.marks = [...this.marks.filter((m) => m.t >= t - KEEP_MS), { t, kind, query }];
    this.#bump();
  }

  fetchedSince(query: QueryId, since: number): boolean {
    return this.marks.some((m) => m.kind === "fetch" && m.query === query && m.t >= since);
  }

  gcDue(id: QueryId, snap: Snap): number | null {
    const busy = this.#busy[id];
    if (!snap.exists || snap.observers > 0 || snap.fetch !== "idle" || busy === undefined) return null;
    return busy + snap.gcTime;
  }

  log(query: QueryId | null, decision: Decision): void {
    this.#seq += 1;
    const entry: Entry = { ...decision, id: this.#seq, t: Date.now(), query };
    this.entries = [entry, ...this.entries].slice(0, LOG_KEEP);
    emitHit({ refs: entry.refs, tone: entry.tone });
    this.#bump();
  }

  #onCache(event: QueryCacheNotifyEvent): void {
    const def = defByHash(event.query.queryHash);
    if (!def) return;
    if (event.type === "added") {
      this.#busy = { ...this.#busy, [def.id]: Date.now() };
      this.seen = new Set([...this.seen, def.id]);
    } else if (event.type === "removed") {
      this.mark("removed", def.id);
      this.log(def.id, onRemoved());
    } else if (event.type === "updated") {
      const { type } = event.action;
      if (type === "fetch" || type === "invalidate") this.mark(type, def.id);
      if (type === "fetch" || type === "invalidate" || type === "success") this.sample();
    }
  }

  #bump(): void {
    this.#version += 1;
    for (const listener of this.#listeners) listener();
  }
}
