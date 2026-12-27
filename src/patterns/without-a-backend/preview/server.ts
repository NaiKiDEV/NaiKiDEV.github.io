import { emitTrace, type Exchange } from "../../../pattern-kit/bus";
import { demoSnapshot, requestEnded, requestStarted } from "./demo";
import { causeFor, noteLatest } from "./tracing";
import { dailyFor, datesBetween, datesFrom, isoDate, UNITS } from "./weather";

interface Endpoint {
  readonly name: string;
  readonly family: string;
  readonly latency: number;
  readonly dates: (params: URLSearchParams) => string[];
}

interface Registry {
  installed: boolean;
  handle: (url: URL) => Promise<Response>;
}

const ENDPOINTS: Readonly<Record<string, Endpoint>> = {
  "api.open-meteo.com/v1/forecast": {
    name: "forecast",
    family: "forecasts",
    latency: 520,
    dates: (params) => datesFrom(isoDate(new Date()), Number(params.get("forecast_days") ?? "7")),
  },
  "archive-api.open-meteo.com/v1/archive": {
    name: "archive",
    family: "climate",
    latency: 260,
    dates: (params) => datesBetween(params.get("start_date") ?? "", params.get("end_date") ?? ""),
  },
};

const JSON_TYPE = "application/json; charset=utf-8";
const KEY = Symbol.for("naikidev.without-a-backend.server");

function registry(): Registry {
  const host = globalThis as typeof globalThis & { [KEY]?: Registry };
  host[KEY] ??= { installed: false, handle };
  return host[KEY];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function numbers(value: string | null): number[] {
  return (value ?? "").split(",").filter(Boolean).map(Number);
}

function timezoneOf(lat: number): string {
  return lat > 56.35 ? "Europe/Riga" : "Europe/Vilnius";
}

function offsetSeconds(timezone: string): number {
  const name = new Intl.DateTimeFormat("en", { timeZone: timezone, timeZoneName: "shortOffset" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? "GMT+2";
  const hours = Number(name.replace("GMT", "") || "0");
  return hours * 3600;
}

function body(endpoint: Endpoint, params: URLSearchParams): unknown {
  const lats = numbers(params.get("latitude"));
  const lons = numbers(params.get("longitude"));
  const variables = (params.get("daily") ?? "").split(",").filter(Boolean);
  const dates = endpoint.dates(params);
  const units = Object.fromEntries(["time", ...variables].filter((v) => v in UNITS).map((v) => [v, UNITS[v]]));
  const locations = lats.map((lat, i) => {
    const lon = lons[i] ?? 0;
    const timezone = timezoneOf(lat);
    return {
      latitude: lat,
      longitude: lon,
      ...(lats.length > 1 ? { location_id: i } : {}),
      utc_offset_seconds: offsetSeconds(timezone),
      timezone,
      daily_units: units,
      daily: dailyFor(lat, lon, dates, variables),
    };
  });
  return lats.length === 1 ? locations[0] : locations;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

async function handle(url: URL): Promise<Response> {
  const endpoint = ENDPOINTS[`${url.host}${url.pathname}`];
  const places = numbers(url.searchParams.get("latitude")).length;
  const sent: Exchange = { method: "GET", url: decodeURIComponent(url.href) };
  if (!endpoint) return new Response(null, { status: 404 });
  const from = causeFor(endpoint.family);
  if (!demoSnapshot().online) {
    emitTrace({ layer: "server", piece: "api", label: `${endpoint.name}: refused, offline`, tone: "error", from });
    throw new TypeError("Failed to fetch");
  }
  const asked = emitTrace({ layer: "server", piece: "api", label: `GET ${endpoint.name}, ${plural(places, "place")}`, http: sent, from });
  requestStarted();
  try {
    await sleep(endpoint.latency);
    const text = JSON.stringify(body(endpoint, url.searchParams));
    const http: Exchange = { ...sent, status: 200, responseType: JSON_TYPE, responseBody: text };
    const answer = emitTrace({ layer: "server", piece: "api", label: `200, ${plural(places, "location")}`, tone: "return", http, from: asked.id });
    noteLatest(endpoint.family, answer.id);
    return new Response(text, { status: 200, headers: { "Content-Type": JSON_TYPE } });
  } finally {
    requestEnded();
  }
}

function hrefOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

export function installOpenMeteo(): void {
  if (typeof window === "undefined") return;
  const r = registry();
  r.handle = handle;
  if (r.installed) return;
  r.installed = true;
  const previous = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(hrefOf(input), window.location.href);
    if (!url.host.endsWith("open-meteo.com")) return previous(input, init);
    return registry().handle(url);
  };
}

installOpenMeteo();
