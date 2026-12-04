import { emitTrace, type Exchange } from "../../../pattern-kit/bus";
import { handleDelivery, type Area } from "../example/server/delivery";
import { noteRequestLeft, noteResponded } from "./tracing";

interface Registry {
  snapshot: DemoSnapshot;
  pending: number;
  listeners: Set<() => void>;
  installed: boolean;
  handle: (request: Request, sentIn: number) => Promise<Response>;
}

export interface DemoSnapshot {
  readonly areaUp: boolean;
  readonly formVersion: number;
}

const LATENCY_MS = 300;
const PATH = "/api/delivery";
const COVERED = ["44", "45", "46"];
const KEY = Symbol.for("naikidev.forms-and-problems.server");

function registry(): Registry {
  const host = globalThis as typeof globalThis & { [KEY]?: Registry };
  host[KEY] ??= { snapshot: { areaUp: true, formVersion: 0 }, pending: 0, listeners: new Set(), installed: false, handle };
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

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function errorCount(body: string): number {
  try {
    const errors = (JSON.parse(body) as { errors?: unknown }).errors;
    return Array.isArray(errors) ? errors.length : 0;
  } catch {
    return 0;
  }
}

function tracedArea(seen: { called: boolean }): Area {
  return {
    async covers(postcode: string): Promise<boolean> {
      seen.called = true;
      emitTrace({ layer: "server", piece: "server", label: "validate(): ok" });
      if (!registry().snapshot.areaUp) {
        emitTrace({ layer: "server", piece: "server", label: `area.covers(${postcode}) threw`, detail: "Postcode service is down", tone: "error" });
        throw new Error("Postcode service is down");
      }
      const covered = COVERED.some((prefix) => postcode.startsWith(prefix));
      emitTrace({ layer: "server", piece: "server", label: `area.covers(${postcode}): ${covered}` });
      return covered;
    },
  };
}

function responseLabel(status: number, body: string): string {
  if (status === 422) return `${status}, ${plural(errorCount(body), "field")}`;
  return String(status);
}

async function handle(request: Request, sentIn: number): Promise<Response> {
  const r = registry();
  const method = request.method.toUpperCase();
  const sent: Exchange = {
    method,
    url: PATH,
    requestType: request.headers.get("Content-Type") ?? undefined,
    requestBody: await request.clone().text(),
  };
  emitTrace({ layer: "services", piece: "api", label: `${method} ${PATH}`, http: sent });
  r.pending += 1;
  try {
    await sleep(LATENCY_MS);
    const seen = { called: false };
    const response = method === "POST" ? await handleDelivery(request, tracedArea(seen)) : new Response(null, { status: 405 });
    const text = await response.clone().text();
    if (response.status === 422 && !seen.called) {
      emitTrace({ layer: "server", piece: "server", label: `validate(): ${plural(errorCount(text), "error")}`, tone: "error" });
    }
    const http: Exchange = {
      ...sent,
      status: response.status,
      responseType: response.headers.get("Content-Type") ?? undefined,
      responseBody: text || undefined,
    };
    emitTrace({ layer: "server", piece: "server", label: responseLabel(response.status, text), detail: text || undefined, tone: "return", http });
    noteResponded(sentIn);
    return response;
  } finally {
    r.pending -= 1;
  }
}

function hrefOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

export function installDeliveryServer(): void {
  if (typeof window === "undefined") return;
  const r = registry();
  r.handle = handle;
  if (r.installed) return;
  r.installed = true;
  const previous = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(hrefOf(input), window.location.href);
    if (url.origin !== window.location.origin || url.pathname !== PATH) return previous(input, init);
    const sentIn = noteRequestLeft();
    return registry().handle(new Request(input instanceof Request ? input : url.href, init), sentIn);
  };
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

export function setAreaUp(up: boolean): void {
  if (registry().snapshot.areaUp === up) return;
  publish({ areaUp: up });
}

export function resetForm(): void {
  publish({ formVersion: registry().snapshot.formVersion + 1 });
}

export function isServerIdle(): boolean {
  return registry().pending === 0;
}

installDeliveryServer();
