import type { Query, QueryCacheNotifyEvent, QueryClient } from "@tanstack/react-query";
import { emitTrace } from "../../../pattern-kit/bus";
import type { RestoreRecord } from "./demo";

interface Screen {
  ranking: string;
  climate: string;
  offline: boolean;
}

const screen: Screen = { ranking: "", climate: "", offline: false };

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
  if (type === "fetch" && query.state.fetchStatus === "fetching") emitTrace({ layer: "logic", piece: "hook", label: `fetch ${key}` });
  else if (type === "pause") emitTrace({ layer: "logic", piece: "hook", label: `${key} paused, offline`, tone: "error" });
  else if (type === "continue") emitTrace({ layer: "logic", piece: "hook", label: `${key} resumed` });
  else if (type === "success") emitTrace({ layer: "logic", piece: "hook", label: `${key}: ${plural(sizeOfData(query.state.data), "place")}`, tone: "return" });
  else if (type === "error") emitTrace({ layer: "logic", piece: "hook", label: `${key} failed`, detail: query.state.error?.message, tone: "error" });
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
        emitTrace({ layer: "logic", piece: "cache", label: `${label} from IndexedDB`, tone: "return" });
      }, 0);
      return;
    }
    if (event.type === "observerAdded" && query.state.status === "success" && query.state.fetchStatus === "idle" && !query.isStale()) {
      emitTrace({ layer: "logic", piece: "hook", label: `${keyOf(query)} from cache`, tone: "return" });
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
    emitTrace({ layer: "services", piece: "core", label: `rankPlaces: ${text(top?.querySelector(".place-name") ?? null)} first`, detail: ranking.split(",").join("\n"), tone: "return" });
    emitTrace({ layer: "presentation", piece: "list", label: `SunnyPlaces: ${plural(rows.length, "row")}`, tone: "return" });
  }
  const hours = rows.map((row) => [text(row.querySelector(".place-name")), text(row.querySelector(".place-last"))]).filter(([, h]) => h !== "");
  const climate = hours.map(([name, h]) => `${name}:${h}`).sort().join(",");
  if (hours.length > 0 && climate !== screen.climate) {
    screen.climate = climate;
    emitTrace({ layer: "services", piece: "core", label: `averageHours: ${plural(hours.length, "place")}`, tone: "return" });
  }
  const offline = scored.length === 0 && text(rows[0]?.querySelector(".place-score") ?? null) === "Offline";
  if (offline && !screen.offline) {
    screen.offline = true;
    screen.ranking = "";
    emitTrace({ layer: "presentation", piece: "list", label: `SunnyPlaces: ${plural(rows.length, "row")}, no forecast`, tone: "error" });
  }
}
