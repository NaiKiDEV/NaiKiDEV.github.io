import { useSyncExternalStore } from "react";
import { createTimeline, type Timeline } from "../example/kernel/timeline";
import { stockApi, type StockApi } from "../example/services/stock-api";
import { createShop, loadShop, type Shop } from "../example/shop/shop";
import { resetServer } from "./server";
import { traceTimeline } from "./tracing";

export type Phase = "loading" | "ready" | "failed";

export interface Session {
  readonly id: number;
  readonly shop: Shop;
  readonly timeline: Timeline;
  readonly phase: Phase;
}

interface Registry {
  session: Session | null;
  next: number;
  listeners: Set<() => void>;
}

const KEY = Symbol.for("naikidev.commands-and-events.session");

function registry(): Registry {
  const host = globalThis as typeof globalThis & { [KEY]?: Registry };
  host[KEY] ??= { session: null, next: 1, listeners: new Set() };
  return host[KEY];
}

function publish(session: Session): void {
  const r = registry();
  r.session = session;
  r.listeners.forEach((listener) => listener());
}

function settle(id: number, phase: Phase): void {
  const current = registry().session;
  if (current?.id === id) publish({ ...current, phase });
}

function isCurrent(id: number): boolean {
  return registry().session?.id === id;
}

function abandoned<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

function sessionApi(id: number): StockApi {
  return {
    levels: () => (isCurrent(id) ? stockApi.levels() : abandoned()),
    reserve: (productId) => (isCurrent(id) ? stockApi.reserve(productId) : abandoned()),
  };
}

export function openSession(): Session {
  const r = registry();
  resetServer();
  const id = r.next++;
  const timeline = createTimeline();
  const shop = createShop(sessionApi(id), timeline);
  traceTimeline(timeline, () => isCurrent(id));
  const session: Session = { id, shop, timeline, phase: "loading" };
  publish(session);
  loadShop(shop).then(
    () => settle(session.id, "ready"),
    () => settle(session.id, "failed"),
  );
  return session;
}

export function getSession(): Session | null {
  return registry().session;
}

export function subscribeSession(listener: () => void): () => void {
  const { listeners } = registry();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSession(): Session | null {
  return useSyncExternalStore(subscribeSession, getSession, () => null);
}

export function isSessionIdle(): boolean {
  const entries = getSession()?.timeline.entries() ?? [];
  const last = entries.at(-1);
  if (!last) return true;
  const busy = Object.values(last.running).some((c) => c !== null);
  const queued = Object.values(last.waiting).some((n) => n > 0);
  return !busy && !queued;
}
