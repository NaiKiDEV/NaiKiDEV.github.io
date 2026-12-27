import type { Query, QueryCacheNotifyEvent, QueryClient } from "@tanstack/react-query";
import { emitTrace, type TraceTone } from "../../../pattern-kit/bus";
import type { RestoreRecord } from "./demo";

interface Screen {
  ranking: string;
  climate: string;
  offline: boolean;
}

const screen: Screen = { ranking: "", climate: "", offline: false };
const latest = new Map<string, number>();
let root: number | null = null;

export function noteRoot(trace: number): void {
  root = trace;
  latest.clear();
}

export function causeFor(family: string): number | null {
  return latest.get(family) ?? root;
}

export function noteLatest(family: string, trace: number): void {
  latest.set(family, trace);
}

function traceHook(query: Query, label: string, tone: TraceTone = "call", detail?: string): void {
  const family = String(query.queryKey[0]);
  noteLatest(family, emitTrace({ layer: "logic", piece: "hook", label, tone, detail, from: causeFor(family) }).id);
}

function keyOf(query: Query): string {
  return `[${query.queryKey.map((part) => JSON.stringify(part)).join(", ")}]`;
}

function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}

function sizeOfData(data: unknown): number {
  return Array.isArray(data) ? data.length : 0;
}

function onUpdated(query: Query, type: string): void {
  const key = keyOf(query);
  if (type === "fetch" && query.state.fetchStatus === "fetching") traceHook(query, `fetch ${key}`);
  else if (type === "pause") traceHook(query, `${key} paused, offline`, "error");
  else if (type === "continue") traceHook(query, `${key} resumed`);
  else if (type === "success") traceHook(query, `${key}: ${plural(sizeOfData(query.state.data), "place")}`, "return");
  else if (type === "error") traceHook(query, `${key} failed`, "error", query.state.error?.message);
}

export function traceCache(client: QueryClient, restore: RestoreRecord | null): () => void {
  let restored = 0;
  let flush = 0;
  const unsubscribe = client.getQueryCache().subscribe((event: QueryCacheNotifyEvent) => {
    const { query } = event;
    if (event.type === "added" && query.state.status === "success") {
      restored += 1;
      window.clearTimeout(flush);
      flush = window.setTimeout(() => {
        const dropped = restore?.dropped.length ?? 0;
        const label = dropped > 0 ? `restored ${restored}, dropped ${dropped}` : `restored ${plural(restored, "query", "queries")}`;
        emitTrace({ layer: "logic", piece: "cache", label: `${label} from IndexedDB`, tone: "return", from: root });
      }, 0);
      return;
    }
    if (event.type === "observerAdded" && query.state.status === "success" && query.state.fetchStatus === "idle" && !query.isStale()) {
      traceHook(query, `${keyOf(query)} from cache`, "return");
      return;
    }
    if (event.type === "updated") onUpdated(query, event.action.type);
  });
  return () => {
    window.clearTimeout(flush);
    unsubscribe();
  };
}

function text(el: Element | null): string {
  return (el?.textContent ?? "").trim();
}

export function resetScreen(): void {
  screen.ranking = "";
  screen.climate = "";
  screen.offline = false;
}

export function readScreen(host: HTMLElement): void {
  const rows = Array.from(host.querySelectorAll(".places > li"));
  if (rows.length === 0) return;
  const places = rows.slice(1);
  const scored = places.filter((row) => row.hasAttribute("data-ready"));
  const ranking = scored.map((row) => `${text(row.querySelector(".place-name"))} ${text(row.querySelector("strong"))}`).join(",");
  if (ranking && ranking !== screen.ranking) {
    screen.ranking = ranking;
    screen.offline = false;
    const top = scored[0];
    const ranked = emitTrace({ layer: "services", piece: "core", label: `rankPlaces: ${text(top?.querySelector(".place-name") ?? null)} first`, detail: ranking.split(",").join("\n"), tone: "return", from: causeFor("forecasts") });
    emitTrace({ layer: "presentation", piece: "list", label: `SunnyPlaces: ${plural(rows.length, "row")}`, tone: "return", from: ranked.id });
  }
  const hours = rows.map((row) => [text(row.querySelector(".place-name")), text(row.querySelector(".place-last"))]).filter(([, h]) => h !== "");
  const climate = hours.map(([name, h]) => `${name}:${h}`).sort().join(",");
  if (hours.length > 0 && climate !== screen.climate) {
    screen.climate = climate;
    emitTrace({ layer: "services", piece: "core", label: `averageHours: ${plural(hours.length, "place")}`, tone: "return", from: causeFor("climate") });
  }
  const offline = scored.length === 0 && text(rows[0]?.querySelector(".place-score") ?? null) === "Offline";
  if (offline && !screen.offline) {
    screen.offline = true;
    screen.ranking = "";
    emitTrace({ layer: "presentation", piece: "list", label: `SunnyPlaces: ${plural(rows.length, "row")}, no forecast`, tone: "error", from: causeFor("forecasts") });
  }
}
