import { seeded, type Random } from "../../figures/kit/tape/random";
import type { Paint, PoolDef, PoolStats, Snapshot, Source, TagStats } from "./types";

export type Step =
  | { t: "move"; from: string; to: string; dur: number; paint?: Paint; small?: boolean }
  | { t: "work"; at: string; dur: number; paint?: Paint }
  | { t: "take"; pool: string; timeout: number }
  | { t: "give"; pool: string };

export type Plan = Generator<Step, boolean, void>;

export type Segment =
  | { t: "move"; from: string; to: string; dur: number; paint: Paint; small: boolean }
  | { t: "work"; at: string; dur: number; paint: Paint }
  | { t: "wait"; paint: Paint };

export interface Watcher {
  segment(id: number, segment: Segment): void;
  resume(id: number): void;
  end(id: number, ok: boolean): void;
}

export interface Pool {
  readonly id: string;
  readonly piece: string;
  size: number;
  busy: number;
  readonly queue: Request[];
  readonly slots: (Request | null)[];
}

export interface Request {
  readonly id: number;
  readonly kind: string;
  readonly start: number;
  readonly plan: Plan;
  readonly token: boolean;
  paint: Paint;
  until: number;
  waiting: { pool: Pool; since: number; timeout: number } | null;
  held: Pool[];
}

export interface SimContext {
  readonly now: number;
  readonly random: Random;
  pool(id: string): Pool;
  resize(id: string, size: number): void;
  spawn(kind: string, paint: Paint, plan: (ctx: SimContext) => Plan): void;
  count(key: string, amount?: number): void;
  record(kind: string, dur: number, ok: boolean): void;
  keep<T>(key: string, make: () => T): T;
  gauge(key: string, value: number): void;
  touch(key: string, index: number): void;
  fill(key: string, index: number, amount: number): void;
}

export interface Sim {
  readonly ctx: SimContext;
  readonly pools: ReadonlyMap<string, Pool>;
  readonly gauges: ReadonlyMap<string, number>;
  readonly heat: ReadonlyMap<string, readonly number[]>;
  readonly fills: ReadonlyMap<string, readonly number[]>;
  setSources(sources: readonly Source[]): void;
  advance(dt: number): void;
  snapshot(): Snapshot;
  watch(watcher: Watcher): void;
}

const TICK = 0.01;
const MAX_STEP = 0.25;
const WINDOW = 4;
const TOKENS = { base: 3.5, perDecade: 2.2 };
const HEAT_SECONDS = 0.5;
const MAX_ACTIVE = 9000;
const EASE = 0.45;

interface Done {
  at: number;
  dur: number;
  ok: boolean;
}

interface Feed {
  source: Source;
  next: number;
  tokenShare: number;
}

const tokensPerSecond = (rate: number): number => TOKENS.base + TOKENS.perDecade * Math.log10(Math.max(rate, 1));

const exp = (random: Random, rate: number): number => -Math.log(1 - random()) / rate;

function percentile(sorted: Float64Array, q: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

function add(lists: Map<string, number[]>, key: string, index: number, amount: number): void {
  const list = lists.get(key) ?? [];
  while (list.length <= index) list.push(0);
  list[index] += amount;
  lists.set(key, list);
}

export function createSim(seed: number, poolDefs: readonly PoolDef[]): Sim {
  const random = seeded(seed);
  const tokenRandom = seeded(seed ^ 0x5bd1e995);
  const pools = new Map<string, Pool>(poolDefs.map((p) => [p.id, { id: p.id, piece: p.piece, size: p.size, busy: 0, queue: [], slots: [] }]));
  const gauges = new Map<string, number>();
  const heat = new Map<string, number[]>();
  const fills = new Map<string, number[]>();
  const kept = new Map<string, unknown>();
  const done = new Map<string, Done[]>();
  const counters = new Map<string, number[]>();
  const usage = new Map<string, { integral: number; smooth: number }>();
  let active: Request[] = [];
  let feeds: Feed[] = [];
  let now = 0;
  let carry = 0;
  let nextId = 1;
  let lastSnapshot = 0;
  let current: Request | null = null;
  let watcher: Watcher | null = null;

  function pool(id: string): Pool {
    const found = pools.get(id);
    if (!found) throw new Error(`no pool "${id}"`);
    return found;
  }

  const ctx: SimContext = {
    get now() {
      return now;
    },
    random,
    pool,
    resize(id, size) {
      const p = pool(id);
      p.size = Math.max(0, Math.round(size));
      grant(p, now);
    },
    spawn(kind, paint, plan) {
      start(kind, paint, plan(ctx), current?.token ?? false, now);
    },
    count(key, amount = 1) {
      const list = counters.get(key) ?? [];
      for (let i = 0; i < amount; i++) list.push(now);
      counters.set(key, list);
    },
    record(kind, dur, ok) {
      record(kind, now, dur, ok);
    },
    keep<T>(key: string, make: () => T): T {
      if (!kept.has(key)) kept.set(key, make());
      return kept.get(key) as T;
    },
    gauge(key, value) {
      gauges.set(key, value);
    },
    touch(key, index) {
      add(heat, key, index, 1 / HEAT_SECONDS);
    },
    fill(key, index, amount) {
      add(fills, key, index, amount);
    },
  };

  function record(kind: string, at: number, dur: number, ok: boolean): void {
    const list = done.get(kind) ?? [];
    list.push({ at, dur, ok });
    done.set(kind, list);
  }

  function start(kind: string, paint: Paint, plan: Plan, token: boolean, at: number): void {
    const request: Request = { id: nextId++, kind, start: at, plan, token, paint, until: at, waiting: null, held: [] };
    if (active.length >= MAX_ACTIVE) {
      record(kind, at, 0, false);
      return;
    }
    active.push(request);
    run(request, at);
  }

  function seat(request: Request, p: Pool): void {
    p.busy++;
    request.held.push(p);
    const free = p.slots.indexOf(null);
    if (free < 0) p.slots.push(request);
    else p.slots[free] = request;
  }

  function cool(dt: number): void {
    const keep = Math.exp(-dt / HEAT_SECONDS);
    for (const list of heat.values()) for (let i = 0; i < list.length; i++) list[i] *= keep;
  }

  function grant(p: Pool, at: number): void {
    while (p.busy < p.size && p.queue.length > 0) {
      const next = p.queue.shift();
      if (!next) return;
      const since = next.waiting?.since ?? at;
      next.waiting = null;
      seat(next, p);
      if (next.token) watcher?.resume(next.id);
      run(next, Math.max(at, since));
    }
  }

  function give(request: Request, p: Pool, at: number): void {
    const index = request.held.indexOf(p);
    if (index < 0) return;
    request.held.splice(index, 1);
    p.busy = Math.max(0, p.busy - 1);
    const slot = p.slots.indexOf(request);
    if (slot >= 0) p.slots[slot] = null;
    grant(p, at);
  }

  function finish(request: Request, ok: boolean, at: number): void {
    request.until = Infinity;
    for (const p of [...request.held]) give(request, p, at);
    record(request.kind, at, at - request.start, ok);
    if (request.token) watcher?.end(request.id, ok);
  }

  function run(request: Request, at: number): void {
    for (;;) {
      const outer = current;
      current = request;
      let next: IteratorResult<Step, boolean>;
      try {
        next = request.plan.next();
      } finally {
        current = outer;
      }
      if (next.done) {
        finish(request, next.value, at);
        return;
      }
      const step = next.value;
      if (step.t === "move" || step.t === "work") {
        if (step.paint) request.paint = step.paint;
        request.until = at + Math.max(step.dur, 0);
        if (request.token) {
          watcher?.segment(
            request.id,
            step.t === "move"
              ? { t: "move", from: step.from, to: step.to, dur: step.dur, paint: request.paint, small: step.small ?? false }
              : { t: "work", at: step.at, dur: step.dur, paint: request.paint },
          );
        }
        if (request.until > now) return;
        at = request.until;
        continue;
      }
      const p = pool(step.pool);
      if (step.t === "give") {
        give(request, p, at);
        continue;
      }
      if (p.busy < p.size && p.queue.length === 0) {
        seat(request, p);
        continue;
      }
      request.waiting = { pool: p, since: at, timeout: step.timeout };
      request.until = Infinity;
      p.queue.push(request);
      if (request.token) watcher?.segment(request.id, { t: "wait", paint: request.paint });
      return;
    }
  }

  function abandon(request: Request, at: number): void {
    const wait = request.waiting;
    if (!wait) return;
    const index = wait.pool.queue.indexOf(request);
    if (index >= 0) wait.pool.queue.splice(index, 1);
    request.waiting = null;
    request.plan.return(false);
    finish(request, false, at);
  }

  function tick(): void {
    const end = now + TICK;
    for (const f of feeds) {
      while (f.next <= end) {
        const at = f.next;
        f.next += exp(random, f.source.rate);
        start(f.source.kind, f.source.paint, f.source.plan(ctx), tokenRandom() < f.tokenShare, at);
      }
    }
    now = end;
    for (const request of active) {
      if (request.waiting) {
        if (now - request.waiting.since > request.waiting.timeout) abandon(request, now);
        continue;
      }
      if (request.until <= now) run(request, request.until);
    }
    active = active.filter((r) => r.until !== Infinity || r.waiting !== null);
    for (const p of pools.values()) {
      const u = usage.get(p.id) ?? { integral: 0, smooth: 0 };
      u.integral += Math.min(p.busy / Math.max(p.size, 1), 1) * TICK;
      usage.set(p.id, u);
    }
  }

  function tagStats(list: Done[]): TagStats {
    const durations = Float64Array.from(list.filter((d) => d.ok), (d) => d.dur).sort();
    const failed = list.length === 0 ? 0 : (list.length - durations.length) / list.length;
    return { p50: percentile(durations, 0.5), p95: percentile(durations, 0.95), failed, count: list.length };
  }

  return {
    ctx,
    pools,
    gauges,
    heat,
    fills,
    setSources(sources) {
      feeds = sources
        .filter((s) => s.rate > 0)
        .map((source) => ({ source, next: now + exp(random, source.rate), tokenShare: Math.min(1, tokensPerSecond(source.rate) / source.rate) }));
    },
    advance(dt) {
      const step = Math.min(Math.max(dt, 0), MAX_STEP);
      cool(step);
      carry += step;
      while (carry >= TICK) {
        carry -= TICK;
        tick();
      }
    },
    snapshot() {
      const since = now - WINDOW;
      const span = Math.max(Math.min(now, WINDOW), TICK);
      const tags: Record<string, TagStats> = {};
      for (const [kind, list] of done) {
        const fresh = list.filter((d) => d.at >= since);
        done.set(kind, fresh);
        tags[kind] = tagStats(fresh);
      }
      const rates: Record<string, number> = {};
      for (const [key, list] of counters) {
        const fresh = list.filter((t) => t >= since);
        counters.set(key, fresh);
        rates[key] = fresh.length / span;
      }
      const elapsed = Math.max(now - lastSnapshot, TICK);
      lastSnapshot = now;
      const poolStats: Record<string, PoolStats> = {};
      for (const p of pools.values()) {
        const u = usage.get(p.id) ?? { integral: 0, smooth: 0 };
        u.smooth += (u.integral / elapsed - u.smooth) * EASE;
        u.integral = 0;
        usage.set(p.id, u);
        poolStats[p.id] = { busy: p.busy, size: p.size, waiting: p.queue.length, use: u.smooth };
      }
      return { tags, pools: poolStats, rates, gauges: Object.fromEntries(gauges) };
    },
    watch(next) {
      watcher = next;
    },
  };
}
