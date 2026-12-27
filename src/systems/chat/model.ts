import { formatCount as count } from "../kit/format";
import type { Plan, SimContext, Step } from "../kit/sim";
import { give, jitter, move, spread, take, work, type Moves } from "../kit/steps";
import type { Layout, Model, Paint, PoolDef, Reading, Snapshot, Source } from "../kit/types";

export interface Setup {
  servers: 1 | 2;
  broker: boolean;
  resume: boolean;
  presence: boolean;
  push: "inline" | "queue";
}

type Server = "a" | "b";

const MESSAGE: Paint = "upload";
const HISTORY: Paint = "read";
const TYPING: Paint = "job";
const PUSH: Paint = "hit";
const MISSED: Paint = "fail";

const PER_PERSON = { message: 1 / 600, typing: 1 / 600, reconnect: 1 / 600 };
const ONE_WAY = 0.035;
const HANDSHAKE_LEGS = 3;
const HOP = 0.001;
const LB_HOP = 0.0005;
const DOWNLINK_MB_S = 4;
const PAGE_MB = 0.012;
const ROOMS = 40;
const ROOM_READ = 0.0025;
const RESUME_READ = 0.003;
const MESSAGE_WRITE = 0.002;
const TYPING_WRITE = 0.001;
const PUBLISH = 0.0003;
const KEYS = 30;
const THROTTLED = 3;
const OFFLINE_SHARE = 0.5;
const PUSH_MEDIAN = 0.12;
const PUSH_SIGMA = 0.6;
const PUSH_STALL = 0.02;
const STALL = { min: 1, max: 3 };
const TO_PHONE = 0.3;
const ENQUEUE = 0.002;
const DB_SIZE = 14;
const BROKER_SIZE = 3;
const PRESENCE_SIZE = 3;
const PUSH_CALLS = 50;
const PUSH_WORKERS = 320;
const WAIT = { message: 10, typing: 5, reconnect: 10, push: 10, save: 10 };
const QUEUE_WAIT = 3600;
const HOT_USE = 0.9;
const HOT_QUEUE = 8;

export const SIZES = { db: DB_SIZE, broker: BROKER_SIZE, presence: PRESENCE_SIZE };

export const POOLS: readonly PoolDef[] = [
  { id: "db", piece: "store", size: DB_SIZE },
  { id: "broker", piece: "broker", size: BROKER_SIZE },
  { id: "presence", piece: "presence", size: PRESENCE_SIZE },
  { id: "app-a.push", piece: "app-a", size: PUSH_CALLS },
  { id: "app-b.push", piece: "app-b", size: PUSH_CALLS },
  { id: "pushers", piece: "queue", size: PUSH_WORKERS },
];

const app = (s: Server): string => `app-${s}`;

function pick(ctx: SimContext, setup: Setup): Server {
  if (setup.servers === 1) return "a";
  return ctx.random() < 0.5 ? "a" : "b";
}

function* toServer(setup: Setup, s: Server, dur: number, paint: Paint, small: boolean): Moves {
  if (setup.servers === 1) {
    yield move("people", app(s), dur, paint, small);
    return;
  }
  yield move("people", "lb", dur, paint, small);
  yield move("lb", app(s), LB_HOP, paint, small);
}

function* toPeople(setup: Setup, s: Server, dur: number, paint: Paint, small: boolean): Moves {
  if (setup.servers === 1) {
    yield move(app(s), "people", dur, paint, small);
    return;
  }
  yield move(app(s), "lb", LB_HOP, paint, small);
  yield move("lb", "people", dur, paint, small);
}

function* hold(pool: string, at: string, dur: number, timeout: number): Moves {
  yield take(pool, timeout);
  yield work(at, dur);
  yield give(pool);
}

function* save(s: Server, dur: number, paint: Paint): Plan {
  yield move(app(s), "store", HOP, paint, true);
  yield* hold("db", "store", dur, WAIT.save);
  return true;
}

function pushCall(ctx: SimContext): number {
  const call = spread(ctx.random, PUSH_MEDIAN, PUSH_SIGMA);
  return ctx.random() < PUSH_STALL ? call + STALL.min + ctx.random() * (STALL.max - STALL.min) : call;
}

function* notify(): Plan {
  yield move("push", "offline", TO_PHONE, PUSH);
  return true;
}

function* pushInline(ctx: SimContext, s: Server): Moves {
  const began = ctx.now;
  const pool = `${app(s)}.push`;
  yield take(pool, WAIT.push);
  const call = pushCall(ctx);
  yield move(app(s), "push", call / 2, PUSH);
  ctx.spawn("notify", PUSH, notify);
  yield move("push", app(s), call / 2, PUSH, true);
  yield give(pool);
  ctx.record("push", ctx.now - began, true);
}

function* pushJob(ctx: SimContext): Plan {
  yield take("pushers", QUEUE_WAIT);
  yield move("queue", "workers", 0.002, PUSH, true);
  const call = pushCall(ctx);
  yield move("workers", "push", call / 2, PUSH);
  ctx.spawn("notify", PUSH, notify);
  yield move("push", "workers", call / 2, PUSH, true);
  yield give("pushers");
  return true;
}

function* enqueue(ctx: SimContext, s: Server): Moves {
  yield move(app(s), "queue", ENQUEUE, PUSH, true);
  ctx.spawn("push", PUSH, pushJob);
  yield move("queue", app(s), HOP, MESSAGE, true);
}

function* relay(setup: Setup, from: Server, to: Server, cost: number, paint: Paint, small: boolean): Generator<Step, boolean, void> {
  if (!setup.broker) {
    if (from === to) return true;
    yield move(app(from), app(to), 0.01, MISSED, small);
    return false;
  }
  yield move(app(from), "broker", HOP, paint, small);
  yield* hold("broker", "broker", cost, WAIT.message);
  yield move("broker", app(to), HOP, paint, small);
  return true;
}

function* message(ctx: SimContext, setup: Setup): Plan {
  const from = pick(ctx, setup);
  const to = pick(ctx, setup);
  yield* toServer(setup, from, jitter(ctx.random, ONE_WAY), MESSAGE, false);
  ctx.count("db.message");
  if (setup.resume) {
    yield move(app(from), "store", HOP, MESSAGE, true);
    yield* hold("db", "store", MESSAGE_WRITE, WAIT.message);
    yield move("store", app(from), HOP, MESSAGE, true);
  } else ctx.spawn("save", MESSAGE, () => save(from, MESSAGE_WRITE, MESSAGE));
  if (ctx.random() < OFFLINE_SHARE) {
    if (setup.push === "inline") yield* pushInline(ctx, from);
    else yield* enqueue(ctx, from);
  }
  if (setup.broker) ctx.count("broker.message");
  const reached = yield* relay(setup, from, to, PUBLISH, MESSAGE, false);
  if (!reached) return false;
  yield* toPeople(setup, to, jitter(ctx.random, ONE_WAY), MESSAGE, false);
  return true;
}

function* typing(ctx: SimContext, setup: Setup): Plan {
  const from = pick(ctx, setup);
  const to = pick(ctx, setup);
  yield* toServer(setup, from, jitter(ctx.random, ONE_WAY), TYPING, true);
  if (setup.presence) {
    ctx.count("presence.typing");
    yield move(app(from), "presence", HOP, TYPING, true);
    yield* hold("presence", "presence", THROTTLED * PUBLISH, WAIT.typing);
    yield move("presence", app(to), HOP, TYPING, true);
  } else {
    ctx.count("db.typing");
    ctx.spawn("save", TYPING, () => save(from, KEYS * TYPING_WRITE, TYPING));
    if (setup.broker) ctx.count("broker.typing");
    const reached = yield* relay(setup, from, to, KEYS * PUBLISH, TYPING, true);
    if (!reached) return false;
  }
  yield* toPeople(setup, to, jitter(ctx.random, ONE_WAY), TYPING, true);
  return true;
}

function* reconnect(ctx: SimContext, setup: Setup): Plan {
  const s = pick(ctx, setup);
  yield* toServer(setup, s, jitter(ctx.random, ONE_WAY) * HANDSHAKE_LEGS, HISTORY, true);
  yield move(app(s), "store", HOP, HISTORY, true);
  ctx.count(setup.resume ? "db.resume" : "db.reload");
  yield* hold("db", "store", setup.resume ? jitter(ctx.random, RESUME_READ) : jitter(ctx.random, ROOMS * ROOM_READ), WAIT.reconnect);
  const payload = setup.resume ? 0 : (ROOMS * PAGE_MB) / DOWNLINK_MB_S;
  yield move("store", app(s), HOP, HISTORY, setup.resume);
  yield* toPeople(setup, s, jitter(ctx.random, ONE_WAY) + payload, HISTORY, setup.resume);
  return true;
}

function sources(setup: Setup, people: number): Source[] {
  return [
    { kind: "message", paint: MESSAGE, rate: people * PER_PERSON.message, plan: (ctx) => message(ctx, setup) },
    { kind: "reconnect", paint: HISTORY, rate: people * PER_PERSON.reconnect, plan: (ctx) => reconnect(ctx, setup) },
    { kind: "typing", paint: TYPING, rate: people * PER_PERSON.typing, plan: (ctx) => typing(ctx, setup) },
  ];
}

function counts(setup: Setup, people: number): Record<string, number> {
  const sockets = people / setup.servers;
  return { people, "sockets-a": sockets, "sockets-b": setup.servers === 2 ? sockets : 0 };
}

function layout(setup: Setup): Layout {
  const servers: Server[] = setup.servers === 2 ? ["a", "b"] : ["a"];
  const pieces = ["people", "offline", "store", "push", ...servers.map(app)];
  const wires: [string, string][] = setup.servers === 2 ? [["people", "lb"], ["lb", "app-a"], ["lb", "app-b"]] : [["people", "app-a"]];
  if (setup.servers === 2) pieces.push("lb");
  const each = (target: string): void => {
    for (const s of servers) wires.push([app(s), target]);
  };
  each("store");
  if (setup.servers === 2 && !setup.broker) wires.push(["app-a", "app-b"]);
  if (setup.broker) {
    pieces.push("broker");
    each("broker");
  }
  if (setup.presence) {
    pieces.push("presence");
    each("presence");
  }
  if (setup.push === "inline") each("push");
  else {
    pieces.push("queue", "workers");
    each("queue");
    wires.push(["queue", "workers"], ["workers", "push"]);
  }
  wires.push(["push", "offline"]);
  return { pieces, wires };
}

const perSecond = (n: number): string => `${count(n)}/s`;
const busy = (use: number, waiting: number): boolean => use > HOT_USE || waiting > HOT_QUEUE;

function server(s: Server): (snap: Snapshot, setup: Setup, people: number) => Reading[] {
  return (snap, setup, people) => {
    const calls = snap.pools[`${app(s)}.push`];
    if (!calls) return [];
    return [
      { label: "push", text: `${Math.round(calls.use * calls.size)}/${calls.size}`, tone: busy(calls.use, calls.waiting) ? "hot" : PUSH },
      { label: "sockets", text: count(people / setup.servers) },
    ];
  };
}

function store(snap: Snapshot): Reading[] {
  const db = snap.pools.db;
  const r = snap.rates;
  const writes = (r["db.message"] ?? 0) + (r["db.typing"] ?? 0) * KEYS;
  const reads = (r["db.reload"] ?? 0) * ROOMS + (r["db.resume"] ?? 0);
  const writeTime = (r["db.message"] ?? 0) * MESSAGE_WRITE + (r["db.typing"] ?? 0) * KEYS * TYPING_WRITE;
  const readTime = (r["db.reload"] ?? 0) * ROOMS * ROOM_READ + (r["db.resume"] ?? 0) * RESUME_READ;
  const hot = db !== undefined && busy(db.use, db.waiting);
  return [
    { label: "reads", text: perSecond(reads), tone: hot && readTime > writeTime ? "hot" : HISTORY },
    { label: "writes", text: perSecond(writes), tone: hot && writeTime >= readTime ? "hot" : MESSAGE },
  ];
}

function broker(snap: Snapshot): Reading[] {
  const pool = snap.pools.broker;
  const hot = pool !== undefined && busy(pool.use, pool.waiting);
  return [
    { label: "typing", text: perSecond((snap.rates["broker.typing"] ?? 0) * KEYS), tone: hot ? "hot" : TYPING },
    { label: "messages", text: perSecond(snap.rates["broker.message"] ?? 0), tone: MESSAGE },
  ];
}

export const model: Model<Setup> = {
  seed: 20_261_206,
  pools: POOLS,
  sources,
  counts,
  layout,
  readings: {
    "app-a": server("a"),
    "app-b": server("b"),
    store,
    broker,
    presence: (snap) => [{ label: "typing", text: perSecond((snap.rates["presence.typing"] ?? 0) * THROTTLED), tone: TYPING }],
    queue: (snap) => {
      const waiting = snap.pools.pushers?.waiting ?? 0;
      return [{ label: "waiting", text: count(waiting), tone: waiting > 200 ? "hot" : PUSH }];
    },
    workers: (snap) => {
      const pool = snap.pools.pushers;
      if (!pool) return [];
      return [{ label: "calls", text: `${Math.round(pool.use * pool.size)}/${pool.size}`, tone: PUSH }];
    },
  },
};
