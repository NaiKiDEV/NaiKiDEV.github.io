import { emitTrace } from "../../../pattern-kit/bus";
import { SEED, productOf, type ServerLine } from "./catalog";
import { noteAnswer, takeRequester } from "./tracing";

interface Outcome {
  readonly status: number;
  readonly label: string;
  readonly body?: unknown;
  readonly lines?: readonly ServerLine[];
}

interface Registry {
  lines: readonly ServerLine[];
  pending: number;
  original: typeof fetch | null;
  handle: (request: Request) => Promise<Response>;
}

const LATENCY_MS = 250;
const PREFIX = "/api/cart";
const KEY = Symbol.for("naikidev.layered-frontend.cart-server");

function registry(): Registry {
  const host = globalThis as typeof globalThis & { [KEY]?: Registry };
  host[KEY] ??= {
    lines: SEED,
    pending: 0,
    original: null,
    handle,
  };
  return host[KEY];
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
  const { lines } = registry();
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
  const by = takeRequester();
  const requestType = request.headers.get("Content-Type") ?? undefined;
  const sent = emitTrace({ layer: "services", piece: "http", label: `${method} ${path}`, from: by, http: { method, url: path, requestType } });
  r.pending += 1;
  try {
    const raw = method === "GET" || method === "HEAD" ? "" : await request.text();
    await sleep(LATENCY_MS);
    const outcome = route(method, path, raw);
    if (outcome.lines) r.lines = outcome.lines;
    const answer = emitTrace({
      layer: "server",
      piece: "server",
      label: outcome.label,
      detail: outcome.body === undefined ? undefined : JSON.stringify(outcome.body),
      tone: outcome.status >= 400 ? "error" : "return",
      from: sent.id,
      http: {
        method,
        url: path,
        requestType,
        requestBody: raw || undefined,
        status: outcome.status,
        responseType: outcome.body === undefined ? undefined : "application/json",
        responseBody: outcome.body === undefined ? undefined : JSON.stringify(outcome.body),
      },
    });
    noteAnswer(by, answer.id);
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

export function isServerIdle(): boolean {
  return registry().pending === 0;
}

export function resetServer(): void {
  registry().lines = SEED;
}

installCartServer();
