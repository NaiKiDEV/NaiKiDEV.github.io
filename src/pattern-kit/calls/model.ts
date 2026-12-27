import type { Exchange, Layer, Trace } from "../bus.ts";
import { spread, type Spacing, type Stop } from "../spread.ts";

const LANES: readonly Layer[] = ["presentation", "logic", "services", "server"];

export const SERVER = LANES.length - 1;
export const LANE_COUNT = LANES.length;

export type CallKind = "start" | "call" | "back" | "self";

export interface CallRow extends Stop {
  readonly trace: Trace;
  readonly kind: CallKind;
  readonly source: number;
  readonly target: number;
  readonly via: number | null;
  readonly label: number;
  readonly root: number;
}

export interface Band {
  readonly id: string;
  readonly lane: number;
  readonly slot: number;
  readonly from: number;
  readonly to: number;
  readonly open: boolean;
}

export interface Flight {
  readonly id: number;
  readonly slot: number;
  readonly from: number;
  readonly to: number | null;
  readonly ms: number | null;
  readonly labelAt: number;
}

export interface CallModel {
  readonly rows: readonly CallRow[];
  readonly bands: readonly Band[];
  readonly flights: readonly Flight[];
  readonly bottom: number;
}

interface Request {
  readonly trace: Trace;
  readonly lane: number;
  readonly root: number;
  answer: Trace | null;
}

export function isOpen(http: Exchange | undefined): boolean {
  return http !== undefined && http.status === undefined && http.failed === undefined;
}

export function laneOf(layer: Layer): number {
  return LANES.indexOf(layer);
}

export function buildCalls(traces: readonly Trace[], spacing: Spacing): CallModel {
  const stops = spread(traces.map((t) => t.at), spacing);
  const known = new Map<number, { readonly control: number; readonly root: number }>();
  const requests: Request[] = [];
  const rows: CallRow[] = [];

  traces.forEach((trace, i) => {
    const stop = stops[i] as Stop;
    const cause = trace.from === undefined ? traces[i - 1]?.id : (trace.from ?? undefined);
    const parent = cause === undefined ? undefined : known.get(cause);
    const own = laneOf(trace.layer);
    const root = parent?.root ?? trace.id;
    const before = parent?.control ?? own;

    if (isOpen(trace.http)) {
      const lane = own === SERVER ? before : own;
      const passes = own !== SERVER && own !== before;
      requests.push({ trace, lane, root, answer: null });
      known.set(trace.id, { control: SERVER, root });
      rows.push({ ...stop, trace, kind: "call", source: before, target: SERVER, via: passes ? own : null, label: SERVER, root });
      return;
    }

    if (trace.http) {
      const { method, url } = trace.http;
      const request = requests.find((r) => r.answer === null && r.trace.http?.method === method && r.trace.http.url === url);
      const lane = request?.lane ?? own;
      if (request) request.answer = trace;
      known.set(trace.id, { control: lane, root: request?.root ?? root });
      rows.push({ ...stop, trace, kind: "back", source: SERVER, target: lane, via: null, label: SERVER, root: request?.root ?? root });
      return;
    }

    known.set(trace.id, { control: own, root });
    const kind: CallKind = parent === undefined ? "start" : own === before ? "self" : own < before ? "back" : "call";
    rows.push({ ...stop, trace, kind, source: before, target: own, via: null, label: own, root });
  });

  return { rows, bands: bandsOf(rows, requests), flights: flightsOf(rows, requests), bottom: stops.at(-1)?.at ?? 0 };
}

function takeSlot(ends: number[], from: number, to: number): number {
  const free = ends.findIndex((end) => end < from);
  const slot = free < 0 ? ends.length : free;
  ends[slot] = to;
  return slot;
}

function bandsOf(rows: readonly CallRow[], requests: readonly Request[]): Band[] {
  const open = new Set(requests.filter((r) => r.answer === null).map((r) => r.root));
  const spans = new Map<string, { lane: number; root: number; from: number; to: number }>();
  rows.forEach((row, i) => {
    for (const lane of new Set([row.source, row.target, row.via])) {
      if (lane === null || lane === SERVER) continue;
      const key = `${row.root}:${lane}`;
      const span = spans.get(key);
      if (span) span.to = i;
      else spans.set(key, { lane, root: row.root, from: i, to: i });
    }
  });
  const ends = Array.from({ length: LANE_COUNT }, (): number[] => []);
  return Array.from(spans, ([id, { lane, root, from, to }]) => {
    const isOpenBand = open.has(root);
    const slot = takeSlot(ends[lane] ?? [], from, isOpenBand ? Infinity : to);
    return { id, lane, slot, from, to, open: isOpenBand };
  }).filter((b) => b.open || b.to > b.from);
}

function flightsOf(rows: readonly CallRow[], requests: readonly Request[]): Flight[] {
  const ends: number[] = [];
  const found: Flight[] = [];
  const indexOf = new Map(rows.map((row, i) => [row.trace.id, i]));
  const taken = new Set<number>();
  const spans = requests.map(({ trace, answer }) => {
    const from = indexOf.get(trace.id) ?? 0;
    const to = answer ? (indexOf.get(answer.id) ?? null) : null;
    return { id: trace.id, slot: takeSlot(ends, from, to ?? Infinity), from, to, ms: answer ? answer.at - trace.at : null };
  });
  for (const span of [...spans].sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity))) {
    const { from, to } = span;
    let labelAt = to ?? from;
    let widest = -1;
    for (let i = from + 1; i <= (to ?? from); i += 1) {
      const gap = rows[i]?.gap ?? 0;
      if (gap < widest || taken.has(i)) continue;
      widest = gap;
      labelAt = i;
    }
    if (to !== null) taken.add(labelAt);
    found.push({ ...span, labelAt });
  }
  return found;
}

export function chainOf(traces: readonly Trace[], id: number): ReadonlySet<number> {
  const causes = new Map(traces.map((t, i) => [t.id, t.from === undefined ? traces[i - 1]?.id : (t.from ?? undefined)]));
  const chain = new Set<number>();
  for (let at: number | undefined = id; at !== undefined && !chain.has(at); at = causes.get(at)) chain.add(at);
  for (const t of traces) {
    const cause = causes.get(t.id);
    if (t.id > id && cause !== undefined && cause >= id && chain.has(cause)) chain.add(t.id);
  }
  return chain;
}
