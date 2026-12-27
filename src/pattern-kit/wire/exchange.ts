import type { Exchange, Trace } from "../bus.ts";
import { parse, step, type Line } from "./json.ts";

export interface Entry {
  readonly id: number;
  readonly exchange: Exchange;
  readonly sentAt: number;
  readonly answeredAt: number | null;
  readonly offset: number;
  readonly first: boolean;
}

export interface Series {
  readonly name: string;
  readonly values: readonly number[];
}

export interface Pair {
  readonly asked: readonly string[];
  readonly answered: readonly string[];
  readonly series: Series | null;
}

export interface Pairs {
  readonly columns: readonly string[];
  readonly series: string | null;
  readonly rows: readonly Pair[];
}

export interface Link {
  readonly from: number;
  readonly to: number;
}

const TOGETHER_MS = 60;
const AXIS_MS = 600;
const AXIS_STEP_MS = 200;

function isDone(exchange: Exchange): boolean {
  return exchange.status !== undefined || exchange.failed !== undefined;
}

export function entriesOf(traces: readonly Trace[]): Entry[] {
  const list: Entry[] = [];
  let start = 0;
  for (const { id, at, http } of traces) {
    if (!http) continue;
    const index = isDone(http) ? list.findIndex((e) => e.answeredAt === null && e.exchange.method === http.method && e.exchange.url === http.url) : -1;
    const open = list[index];
    if (open) {
      list[index] = { ...open, exchange: http, answeredAt: at };
      continue;
    }
    const joins = list.some((e) => e.answeredAt === null) || (list.length > 0 && at - start < TOGETHER_MS);
    if (!joins) start = at;
    list.push({ id, exchange: http, sentAt: at, answeredAt: isDone(http) ? at : null, offset: at - start, first: !joins });
  }
  return list;
}

export function axisOf(entries: readonly Entry[]): number {
  const ends = entries.map((e) => (e.answeredAt === null ? 0 : e.offset + e.answeredAt - e.sentAt));
  return Math.max(AXIS_MS, Math.ceil(Math.max(0, ...ends) / AXIS_STEP_MS) * AXIS_STEP_MS);
}

export function pathOf(url: string): string {
  const bare = url.split("?")[0] ?? url;
  return /^https?:/.test(bare) ? new URL(bare).pathname : bare;
}

export function queryOf(url: string): [string, string][] {
  const at = url.indexOf("?");
  return at < 0 ? [] : Array.from(new URLSearchParams(url.slice(at + 1)));
}

export function hostOf(url: string): string | null {
  return /^https?:/.test(url) ? new URL(url).host : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function seriesIn(value: unknown, path = ""): Series | null {
  if (!isRecord(value)) return null;
  for (const [key, v] of Object.entries(value)) {
    const name = path ? `${path}.${key}` : key;
    if (Array.isArray(v) && v.length > 0 && v.every((n) => typeof n === "number")) return { name, values: v as number[] };
    const inner = seriesIn(v, name);
    if (inner) return inner;
  }
  return null;
}

export function pairsOf(exchange: Exchange): Pairs | null {
  const lists = queryOf(exchange.url)
    .map(([name, value]) => ({ name, values: value.split(",") }))
    .filter(({ values }) => values.length > 1 && values.every((v) => v !== "" && Number.isFinite(Number(v))));
  const count = lists[0]?.values.length ?? 0;
  if (count === 0 || lists.some((l) => l.values.length !== count)) return null;
  const columns = lists.map((l) => l.name);
  const body = parse(exchange.responseBody);
  const items = Array.isArray(body) && body.length === count ? (body as unknown[]) : null;
  const rows = Array.from({ length: count }, (_, i): Pair => {
    const item = items?.[i];
    return {
      asked: lists.map((l) => l.values[i] ?? ""),
      answered: isRecord(item) ? columns.map((c) => String(item[c] ?? "")) : [],
      series: seriesIn(item),
    };
  });
  return { columns, series: rows[0]?.series?.name ?? null, rows };
}

export function pointerLinks(exchange: Exchange, request: readonly Line[], response: readonly Line[]): Link[] {
  const problem = parse(exchange.responseBody);
  const errors = isRecord(problem) && Array.isArray(problem.errors) ? (problem.errors as unknown[]) : [];
  return errors.flatMap((error, i) => {
    const pointer = isRecord(error) ? error.pointer : undefined;
    if (typeof pointer !== "string") return [];
    const from = response.findIndex((line) => line.pointer === step(step("/errors", i), "pointer"));
    const to = request.findIndex((line) => line.pointer === pointer);
    return from < 0 || to < 0 ? [] : [{ from, to }];
  });
}
