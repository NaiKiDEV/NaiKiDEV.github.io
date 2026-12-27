import { emitTrace } from "../../../pattern-kit/bus";
import type { Levels } from "../example/services/stock-api";
import { noteAnswer, requestCause } from "./tracing";

interface Answer {
  readonly status: number;
  readonly label: string;
  readonly type: string;
  readonly body: unknown;
}

interface Registry {
  levels: Levels;
  generation: number;
  pending: number;
  installed: boolean;
  handle: (request: Request) => Promise<Response>;
}

const SEED: Levels = { mug: 2, notebook: 6, pen: 12 };
const LEVELS_MS = 220;
const RESERVE_MS = 480;
const PREFIX = "/api/stock";
const KEY = Symbol.for("naikidev.commands-and-events.server");

function registry(): Registry {
  const host = globalThis as typeof globalThis & { [KEY]?: Registry };
  host[KEY] ??= { levels: { ...SEED }, generation: 0, pending: 0, installed: false, handle };
  return host[KEY];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function productOf(raw: string): string | null {
  try {
    const { productId } = JSON.parse(raw) as { productId?: unknown };
    return typeof productId === "string" ? productId : null;
  } catch {
    return null;
  }
}

function reserveOne(raw: string): Answer {
  const r = registry();
  const id = productOf(raw);
  const left = id === null ? undefined : r.levels[id];
  if (id === null || left === undefined) {
    return { status: 400, label: "400, unknown product", type: "application/problem+json", body: { title: "Unknown product", status: 400 } };
  }
  if (left === 0) {
    return { status: 409, label: `409, ${id} sold out`, type: "application/problem+json", body: { title: "Sold out", status: 409 } };
  }
  r.levels = { ...r.levels, [id]: left - 1 };
  return { status: 201, label: `201, ${left - 1} ${id} left`, type: "application/json", body: { left: left - 1 } };
}

function route(method: string, path: string, raw: string): Answer {
  if (path === PREFIX && method === "GET") {
    return { status: 200, label: "200, stock levels", type: "application/json", body: registry().levels };
  }
  if (path === `${PREFIX}/reservations` && method === "POST") return reserveOne(raw);
  return { status: 404, label: "404", type: "application/problem+json", body: { title: "Not found", status: 404 } };
}

async function handle(request: Request): Promise<Response> {
  const r = registry();
  const cause = requestCause();
  const { pathname: path } = new URL(request.url);
  const method = request.method.toUpperCase();
  const requestType = request.headers.get("Content-Type") ?? undefined;
  const raw = method === "GET" ? "" : await request.text();
  const generation = r.generation;
  const sent = emitTrace({ layer: "services", piece: "api", label: `${method} ${path}`, from: cause?.trace ?? null, http: { method, url: path, requestType, requestBody: raw || undefined } });
  r.pending += 1;
  try {
    await sleep(method === "GET" ? LEVELS_MS : RESERVE_MS);
    if (generation !== r.generation) return new Response(null, { status: 503 });
    const answer = route(method, path, raw);
    const body = JSON.stringify(answer.body);
    const answered = emitTrace({
      layer: "server",
      piece: "server",
      label: answer.label,
      detail: body,
      tone: answer.status >= 400 ? "error" : "return",
      from: sent.id,
      http: { method, url: path, requestType, requestBody: raw || undefined, status: answer.status, responseType: answer.type, responseBody: body },
    });
    noteAnswer(cause, answered.id);
    return new Response(body, { status: answer.status, headers: { "Content-Type": answer.type } });
  } finally {
    r.pending -= 1;
  }
}

function hrefOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

export function installStockServer(): void {
  if (typeof window === "undefined") return;
  const r = registry();
  r.handle = handle;
  if (r.installed) return;
  r.installed = true;
  const previous = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(hrefOf(input), window.location.href);
    const ours = url.origin === window.location.origin && url.pathname.startsWith(PREFIX);
    if (!ours) return previous(input, init);
    return registry().handle(new Request(input instanceof Request ? input : url.href, init));
  };
}

export function resetServer(): void {
  const r = registry();
  r.levels = { ...SEED };
  r.generation += 1;
}

export function isServerIdle(): boolean {
  return registry().pending === 0;
}

installStockServer();
