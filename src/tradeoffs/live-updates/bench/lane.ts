import { RUN_MS } from "../model/constants.ts";
import type { ConnSpan, Hop, Trace, Wire } from "../model/log.ts";
import type { Path, Plan } from "../model/plan.ts";

export type Rail = "server" | "proxy" | "client";
export type Phase = "dialing" | "open" | "dead";

export interface Wait {
  readonly id: number;
  readonly rail: "server" | "proxy";
  readonly from: number;
  readonly to: number;
  readonly level: number;
  readonly missed: boolean;
}

export interface Fall {
  readonly from: Rail;
  readonly to: Rail;
  readonly sent: number;
  readonly got: number;
  readonly ids: readonly number[];
  readonly level: number;
}

export interface Band {
  readonly wire: number;
  readonly kind: Wire["kind"];
  readonly phase: Phase;
  readonly from: number;
  readonly to: number;
  readonly carried: boolean;
}

export interface Cross {
  readonly at: number;
  readonly rail: Rail;
}

export interface Peak {
  readonly count: number;
  readonly rail: "server" | "proxy";
  readonly at: number;
}

export interface Lane {
  readonly waits: readonly Wait[];
  readonly falls: readonly Fall[];
  readonly bands: readonly Band[];
  readonly crosses: readonly Cross[];
  readonly empties: readonly number[];
  readonly depth: Readonly<Record<"server" | "proxy", number>>;
  readonly peak: Peak | null;
  readonly batch: number;
  readonly arrivals: readonly number[];
}

type Stretch = Omit<Wait, "level">;

interface Trip {
  readonly from: "server" | "proxy";
  readonly to: Rail;
  readonly sent: number;
  readonly got: number;
  readonly id: number;
}

function carriers(trace: Trace): (id: number, delivered: number | null) => readonly Hop[] {
  const single = new Map<number, Hop[]>();
  const batches = new Map<number, Hop>();
  for (const hop of trace.hops) {
    if (hop.dir !== "down") continue;
    if (hop.change !== null) {
      const list = single.get(hop.change);
      if (list) list.push(hop);
      else single.set(hop.change, [hop]);
    } else if (hop.note === "changes" && hop.got !== null) {
      batches.set(hop.got, hop);
    }
  }
  return (id, delivered) => {
    const own = (single.get(id) ?? []).filter((hop) => hop.held !== null || hop.got !== null);
    const batch = delivered === null ? undefined : batches.get(delivered);
    return own.length === 0 && batch ? [batch] : own;
  };
}

function routes(trace: Trace, plan: Plan): { stretches: readonly Stretch[]; trips: readonly Trip[] } {
  const conns = new Map(trace.conns.map((conn) => [conn.id, conn]));
  const hopsFor = carriers(trace);
  const stretches: Stretch[] = [];
  const trips: Trip[] = [];
  for (const { at, change } of plan.changes) {
    const { id } = change;
    const delivered = trace.delivered[id] ?? null;
    const missed = delivered === null;
    let since = at;
    for (const hop of hopsFor(id, delivered)) {
      if (delivered !== null && hop.sent > delivered) break;
      stretches.push({ id, rail: "server", from: since, to: hop.sent, missed });
      if (hop.held === null) {
        trips.push({ id, from: "server", to: "client", sent: hop.sent, got: hop.got ?? hop.sent });
        since = RUN_MS;
        break;
      }
      const left = hop.got ?? conns.get(hop.conn)?.closed ?? RUN_MS;
      trips.push({ id, from: "server", to: "proxy", sent: hop.sent, got: hop.held });
      stretches.push({ id, rail: "proxy", from: hop.held, to: left, missed });
      since = left;
      if (hop.got !== null) {
        trips.push({ id, from: "proxy", to: "client", sent: left, got: left });
        since = RUN_MS;
        break;
      }
    }
    if (missed && since < RUN_MS) stretches.push({ id, rail: "server", from: since, to: RUN_MS, missed });
  }
  return { stretches, trips };
}

function stacked(stretches: readonly Stretch[], rail: "server" | "proxy"): readonly Wait[] {
  const freeAt: number[] = [];
  return stretches
    .filter((s) => s.rail === rail && s.to > s.from)
    .toSorted((a, b) => a.from - b.from || a.id - b.id)
    .map((s) => {
      const open = freeAt.findIndex((t) => t <= s.from);
      const level = open === -1 ? freeAt.length : open;
      freeAt[level] = s.to;
      return { ...s, level };
    });
}

function grouped(trips: readonly Trip[], levels: ReadonlyMap<string, number>): readonly Fall[] {
  const groups = new Map<string, { trip: Trip; ids: number[]; level: number }>();
  for (const trip of trips) {
    const key = `${trip.from}:${trip.to}:${trip.sent}:${trip.got}`;
    const level = levels.get(`${trip.from}:${trip.id}:${trip.sent}`) ?? 0;
    const group = groups.get(key);
    if (group) {
      group.ids.push(trip.id);
      group.level = Math.max(group.level, level);
    } else groups.set(key, { trip, ids: [trip.id], level });
  }
  return [...groups.values()].map(({ trip, ids, level }) => ({ from: trip.from, to: trip.to, sent: trip.sent, got: trip.got, ids, level }));
}

export function phasesOf(wire: Wire, conn: ConnSpan | undefined): readonly { phase: Phase; from: number; to: number }[] {
  const end = wire.end ?? RUN_MS;
  if (!conn) return [{ phase: "dialing", from: wire.start, to: end }];
  const opened = Math.max(wire.start, conn.opened);
  const died = conn.died !== null && conn.died < end ? Math.max(conn.died, opened) : null;
  const all = [
    { phase: "dialing", from: wire.start, to: opened },
    { phase: "open", from: opened, to: died ?? end },
    { phase: "dead", from: died ?? end, to: end },
  ] as const;
  return all.filter((p) => p.to > p.from);
}

function crossOf(wire: Wire, conn: ConnSpan | undefined): Cross | null {
  if (wire.end === null) return null;
  if (wire.outcome === "cut") return { at: conn?.closed ?? wire.end, rail: "proxy" };
  if (wire.outcome === "refused") return { at: wire.end, rail: "proxy" };
  return wire.outcome === "lost" ? { at: wire.end, rail: "client" } : null;
}

function peakOf(waits: readonly Wait[]): Peak | null {
  const top = waits.reduce<Wait | null>((best, w) => (best === null || w.level > best.level ? w : best), null);
  return top && top.level > 0 ? { count: top.level + 1, rail: top.rail, at: top.to } : null;
}

export function laneOf(trace: Trace, plan: Plan): Lane {
  const { stretches, trips } = routes(trace, plan);
  const server = stacked(stretches, "server");
  const proxy = stacked(stretches, "proxy");
  const waits = [...server, ...proxy];
  const falls = grouped(trips, new Map(waits.map((w) => [`${w.rail}:${w.id}:${w.to}`, w.level])));
  const conns = new Map(trace.conns.map((conn) => [conn.id, conn]));
  const connOf = (wire: Wire) => (wire.conn === null ? undefined : conns.get(wire.conn));
  const depth = {
    server: server.reduce((most, w) => Math.max(most, w.level + 1), 0),
    proxy: proxy.reduce((most, w) => Math.max(most, w.level + 1), 0),
  };
  return {
    waits,
    falls,
    bands: trace.wires.flatMap((wire, index) =>
      phasesOf(wire, connOf(wire)).map((p) => ({ ...p, wire: index, kind: wire.kind, carried: wire.outcome === "data" })),
    ),
    crosses: trace.wires.flatMap((wire) => crossOf(wire, connOf(wire)) ?? []),
    empties: trace.wires.flatMap((wire) => (wire.outcome === "empty" && wire.end !== null ? [wire.end] : [])),
    depth,
    peak: peakOf(depth.proxy > depth.server ? proxy : server),
    batch: falls.reduce((most, f) => (f.to === "client" ? Math.max(most, f.ids.length) : most), 0),
    arrivals: trace.delivered.flatMap((at) => at ?? []).toSorted((a, b) => a - b),
  };
}

export function depthWithin(lane: Lane, from: number, to: number): Lane["depth"] {
  const deepest = (rail: Wait["rail"]) => lane.waits.reduce((most, w) => (w.rail === rail && w.from <= to && w.to >= from ? Math.max(most, w.level + 1) : most), 0);
  return { server: deepest("server"), proxy: deepest("proxy") };
}

export const hasProxy = (path: Path): boolean => path !== "direct";

export function countUpTo(sorted: readonly number[], t: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid] <= t) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function waitingAt(lane: Lane, plan: Plan, t: number): number {
  let made = 0;
  while (made < plan.changes.length && plan.changes[made].at <= t) made += 1;
  return made - countUpTo(lane.arrivals, t);
}
