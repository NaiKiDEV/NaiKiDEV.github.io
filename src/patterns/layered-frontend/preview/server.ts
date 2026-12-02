import { emitTrace } from "../../../pattern-kit/bus";
import { SEED, productOf, type ServerLine } from "./catalog";

export type ServerCause = "request" | "reset";

export interface ServerSnapshot {
  readonly lines: readonly ServerLine[];
  readonly version: number;
  readonly cause: ServerCause;
}

interface Outcome {
  readonly status: number;
  readonly label: string;
  readonly body?: unknown;
  readonly lines?: readonly ServerLine[];
}

interface Registry {
  snapshot: ServerSnapshot;
  listeners: Set<() => void>;
  pending: number;
  original: typeof fetch | null;
  handle: (request: Request) => Promise<Response>;
}

const LATENCY_MS = 250;
const PREFIX = "/api/cart";
const KEY = Symbol.for("naikidev.layered-frontend.server");

function registry(): Registry {
  const host = globalThis as typeof globalThis & { [KEY]?: Registry };
  host[KEY] ??= {
    snapshot: { lines: SEED, version: 0, cause: "reset" },
    listeners: new Set(),
    pending: 0,
    original: null,
    handle,
  };
  return host[KEY];
}

function commit(patch: Partial<Omit<ServerSnapshot, "version">>, cause: ServerCause): void {
  const r = registry();
  r.snapshot = { ...r.snapshot, ...patch, cause, version: r.snapshot.version + 1 };
}

function notify(): void {
  registry().listeners.forEach((listener) => listener());
}

function wire(line: ServerLine): Record<string, string | number> {
  return { sku: line.sku, unit_price_cents: productOf(line.sku)?.price ?? 0, qty: line.qty };
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function parse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function readLines(body: unknown): ServerLine[] | null {
  const items = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return null;
  const lines = items.map((item: unknown) => {
    const { sku, qty } = (item ?? {}) as { sku?: unknown; qty?: unknown };
    const ok = typeof sku === "string" && productOf(sku) && typeof qty === "number" && Number.isInteger(qty) && qty > 0;
    return ok ? { sku: sku as string, qty: qty as number } : null;
  });
  return lines.every((l) => l !== null) ? (lines as ServerLine[]) : null;
}

function route(method: string, path: string, raw: string): Outcome {
  const { lines } = registry().snapshot;
  if (path === PREFIX && method === "GET") {
    return { status: 200, label: `200, ${plural(lines.length, "item")}`, body: { items: lines.map(wire) } };
  }
  if (path === PREFIX && method === "PUT") {
    const next = readLines(parse(raw));
    if (!next) return { status: 400, label: "400, bad cart" };
    return { status: 204, label: `204, ${plural(next.length, "item")} saved`, lines: next };
  }
  return path === PREFIX ? { status: 405, label: `405, no ${method} here` } : { status: 404, label: "404" };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function handle(request: Request): Promise<Response> {
  const r = registry();
  const { pathname: path } = new URL(request.url);
  const method = request.method.toUpperCase();
  emitTrace({ layer: "services", piece: "http", label: `${method} ${path}`, http: { method, url: path, requestType: request.headers.get("Content-Type") ?? undefined } });
  r.pending += 1;
  try {
    const raw = method === "GET" || method === "HEAD" ? "" : await request.text();
    await sleep(LATENCY_MS);
    const outcome = route(method, path, raw);
    if (outcome.lines) commit({ lines: outcome.lines }, "request");
    emitTrace({
      layer: "server",
      piece: "server",
      label: outcome.label,
      detail: outcome.body === undefined ? undefined : JSON.stringify(outcome.body),
      tone: outcome.status >= 400 ? "error" : "return",
      http: {
        method,
        url: path,
        requestType: request.headers.get("Content-Type") ?? undefined,
        requestBody: raw || undefined,
        status: outcome.status,
        responseType: outcome.body === undefined ? undefined : "application/json",
        responseBody: outcome.body === undefined ? undefined : JSON.stringify(outcome.body),
      },
    });
    if (outcome.lines) notify();
    if (outcome.body === undefined) return new Response(null, { status: outcome.status });
    return new Response(JSON.stringify(outcome.body), {
      status: outcome.status,
      headers: { "Content-Type": "application/json" },
    });
  } finally {
    r.pending -= 1;
  }
}

function hrefOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

export function installCartServer(): void {
  if (typeof window === "undefined") return;
  const r = registry();
  r.handle = handle;
  if (r.original) return;
  const original = window.fetch.bind(window);
  r.original = original;
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(hrefOf(input), window.location.href);
    const ours = url.origin === window.location.origin && url.pathname.startsWith(PREFIX);
    if (!ours) return original(input, init);
    return registry().handle(new Request(input instanceof Request ? input : url.href, init));
  };
}

export function serverSnapshot(): ServerSnapshot {
  return registry().snapshot;
}

export function subscribeServer(listener: () => void): () => void {
  const { listeners } = registry();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isServerIdle(): boolean {
  return registry().pending === 0;
}

export function resetServer(): void {
  commit({ lines: SEED }, "reset");
  notify();
}

installCartServer();
