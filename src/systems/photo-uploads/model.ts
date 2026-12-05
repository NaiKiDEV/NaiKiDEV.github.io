import type { Random } from "../../figures/kit/tape/random";
import type { Plan, SimContext, Step } from "../kit/sim";
import type { Layout, Model, Paint, PoolDef, Reading, Snapshot, Source } from "../kit/types";

export interface Setup {
  servers: 1 | 2;
  files: "disk" | "bucket";
  uploads: "app" | "direct";
  thumbs: "inline" | "queue";
  cdn: boolean;
}

type Region = "near" | "far";
type Server = "a" | "b";
type Moves = Generator<Step, void, void>;

const DAY = 86_400;
const PEAK = 3;
const PER_PERSON_DAY = { upload: 1.44, feed: 6, photo: 60 };
const FAR_SHARE = 0.3;
const ONE_WAY: Record<Region, number> = { near: 0.015, far: 0.11 };
const TO_EDGE = 0.008;
const EDGE_TO_BUCKET: Record<Region, number> = { near: 0.012, far: 0.1 };
const LB_HOP = 0.0005;
const PHOTO_MB = 4;
const UPLINK_MB_S = 1;
const DOWNLINK_MB_S = 5;
const IN_REGION_MB_S = 100;
const THUMB_MB = 0.15;
const FEED_MB = 0.03;
const RESIZE = 0.5;
const FEED_CPU = 0.008;
const FEED_DB = 0.025;
const SIGN_CPU = 0.002;
const DISK_WRITE = 0.02;
const DISK_READ = 0.004;
const BUCKET_WRITE = 0.06;
const BUCKET_READ = 0.03;
const EDGE_READ = 0.002;
const ENQUEUE = 0.004;
const ACK = 0.001;
const WORKERS = 16;
const CORES = 4;
const THUMB_MIN = 8;
const THUMB_MAX = 64;
const THUMB_STEP = 8;
const THUMB_BURST = 16;
const SCALE_UP_AFTER = 1.5;
const SCALE_DOWN_AFTER = 6;
const CACHE_SIZE = 4000;
const NEW_CONNECTION = 0.3;
const HANDSHAKE_LEGS = 4;
const CATALOGUE = 20_000;
const FRESH = 2_000;
const FRESH_SHARE = 0.1;
const WAIT = { upload: 30, feed: 8, photo: 8 };
const QUEUE_WAIT = 3600;
const HOT_USE = 0.9;
const HOT_QUEUE = 8;

export const POOLS: readonly PoolDef[] = [
  { id: "app-a.workers", piece: "app-a", size: WORKERS, lamps: true, pile: "side" },
  { id: "app-a.cores", piece: "app-a", size: CORES },
  { id: "app-b.workers", piece: "app-b", size: WORKERS, lamps: true, pile: "side" },
  { id: "app-b.cores", piece: "app-b", size: CORES },
  { id: "thumbs", piece: "queue", size: THUMB_MIN, pile: "top" },
];

function normal(random: Random): number {
  const u = Math.max(random(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

const spread = (random: Random, median: number, sigma: number): number => median * Math.exp(sigma * normal(random));
const jitter = (random: Random, value: number): number => value * (0.85 + random() * 0.3);

const move = (from: string, to: string, dur: number, paint?: Paint, small = false): Step => ({ t: "move", from, to, dur, paint, small });
const work = (at: string, dur: number, paint?: Paint): Step => ({ t: "work", at, dur, paint });
const take = (pool: string, timeout: number): Step => ({ t: "take", pool, timeout });
const give = (pool: string): Step => ({ t: "give", pool });

interface State {
  photos: Server[];
  caches: Record<Region, Map<number, true>>;
  scaledAt: number;
}

const state = (ctx: SimContext): State =>
  ctx.keep("photos", () => ({
    photos: Array.from({ length: CATALOGUE }, () => "a" as Server),
    caches: { near: new Map(), far: new Map() },
    scaledAt: -Infinity,
  }));

function pickServer(ctx: SimContext, setup: Setup): Server {
  if (setup.servers === 1) return "a";
  return ctx.random() < 0.5 ? "a" : "b";
}

function pickPhoto(ctx: SimContext): number {
  const { photos } = state(ctx);
  if (ctx.random() < FRESH_SHARE) return photos.length - 1 - Math.floor(ctx.random() * Math.min(FRESH, photos.length));
  const u = ctx.random();
  return Math.min(Math.floor(Math.exp(u * u * Math.log(CATALOGUE + 1))) - 1, CATALOGUE - 1);
}

function* toApp(region: Region, server: Server, setup: Setup, dur: number, paint: Paint, small: boolean): Moves {
  if (setup.servers === 1) {
    yield move(region, `app-${server}`, dur, paint, small);
    return;
  }
  yield move(region, "lb", dur, paint, small);
  yield move("lb", `app-${server}`, LB_HOP, paint, small);
}

function* fromApp(region: Region, server: Server, setup: Setup, dur: number, paint: Paint, small: boolean): Moves {
  if (setup.servers === 1) {
    yield move(`app-${server}`, region, dur, paint, small);
    return;
  }
  yield move(`app-${server}`, "lb", LB_HOP, paint, small);
  yield move("lb", region, dur, paint, small);
}

function* roundTrip(from: string, to: string, out: number, back: number, paint: Paint, smallOut: boolean, smallBack: boolean): Moves {
  yield move(from, to, out, paint, smallOut);
  yield move(to, from, back, paint, smallBack);
}

function* resize(ctx: SimContext, server: Server): Moves {
  yield take(`app-${server}.cores`, WAIT.upload);
  yield work(`app-${server}`, jitter(ctx.random, RESIZE));
  yield give(`app-${server}.cores`);
}

function* uploadThroughApp(ctx: SimContext, setup: Setup, region: Region): Plan {
  const server = pickServer(ctx, setup);
  const size = spread(ctx.random, PHOTO_MB, 0.35);
  const sending = size / spread(ctx.random, UPLINK_MB_S, 0.5);
  yield take(`app-${server}.workers`, WAIT.upload);
  yield* toApp(region, server, setup, ONE_WAY[region] + sending, "upload", false);
  yield* resize(ctx, server);
  if (setup.files === "disk") yield* roundTrip(`app-${server}`, `disk-${server}`, DISK_WRITE, ACK, "upload", false, true);
  else {
    ctx.count("bucket.write");
    yield* roundTrip(`app-${server}`, "bucket", BUCKET_WRITE + size / IN_REGION_MB_S, ACK, "upload", false, true);
  }
  state(ctx).photos.push(server);
  yield give(`app-${server}.workers`);
  yield* fromApp(region, server, setup, ONE_WAY[region], "upload", true);
  return true;
}

function* thumbnails(ctx: SimContext): Plan {
  const size = spread(ctx.random, PHOTO_MB, 0.35);
  yield take("thumbs", QUEUE_WAIT);
  yield move("queue", "thumbs", 0.002, "job");
  ctx.count("bucket.read");
  yield* roundTrip("thumbs", "bucket", BUCKET_READ, size / IN_REGION_MB_S, "job", true, false);
  yield work("thumbs", jitter(ctx.random, RESIZE));
  ctx.count("bucket.write");
  yield* roundTrip("thumbs", "bucket", BUCKET_WRITE, ACK, "job", false, true);
  yield give("thumbs");
  const pool = ctx.pool("thumbs");
  const s = state(ctx);
  if (pool.queue.length === 0 && pool.busy < pool.size / 2 && pool.size > THUMB_MIN && ctx.now - s.scaledAt > SCALE_DOWN_AFTER) {
    s.scaledAt = ctx.now;
    ctx.resize("thumbs", pool.size - THUMB_STEP);
  }
  return true;
}

function scaleUp(ctx: SimContext): void {
  const pool = ctx.pool("thumbs");
  const s = state(ctx);
  if (pool.queue.length <= pool.size / 2 || pool.size >= THUMB_MAX || ctx.now - s.scaledAt < SCALE_UP_AFTER) return;
  s.scaledAt = ctx.now;
  ctx.resize("thumbs", Math.min(THUMB_MAX, pool.size + THUMB_BURST));
}

function* finish(ctx: SimContext, setup: Setup, region: Region, size: number): Moves {
  const server = pickServer(ctx, setup);
  yield* toApp(region, server, setup, ONE_WAY[region], "upload", true);
  yield take(`app-${server}.workers`, WAIT.upload);
  if (setup.thumbs === "inline") {
    ctx.count("bucket.read");
    yield* roundTrip(`app-${server}`, "bucket", BUCKET_READ, size / IN_REGION_MB_S, "upload", true, false);
    yield* resize(ctx, server);
    ctx.count("bucket.write");
    yield* roundTrip(`app-${server}`, "bucket", BUCKET_WRITE, ACK, "upload", false, true);
  } else {
    yield move(`app-${server}`, "queue", ENQUEUE, "upload", true);
    ctx.spawn("job", "job", thumbnails);
    scaleUp(ctx);
    yield move("queue", `app-${server}`, ACK, "upload", true);
  }
  state(ctx).photos.push(server);
  yield give(`app-${server}.workers`);
  yield* fromApp(region, server, setup, ONE_WAY[region], "upload", true);
}

function* uploadDirect(ctx: SimContext, setup: Setup, region: Region): Plan {
  const server = pickServer(ctx, setup);
  const size = spread(ctx.random, PHOTO_MB, 0.35);
  const sending = size / spread(ctx.random, UPLINK_MB_S, 0.5);
  yield* toApp(region, server, setup, ONE_WAY[region], "upload", true);
  yield take(`app-${server}.workers`, WAIT.upload);
  yield take(`app-${server}.cores`, WAIT.upload);
  yield work(`app-${server}`, SIGN_CPU);
  yield give(`app-${server}.cores`);
  yield give(`app-${server}.workers`);
  yield* fromApp(region, server, setup, ONE_WAY[region], "upload", true);
  ctx.count("bucket.write");
  yield move(region, "bucket", ONE_WAY[region] + sending, "upload");
  yield work("bucket", BUCKET_WRITE);
  yield move("bucket", region, ONE_WAY[region], "upload", true);
  yield* finish(ctx, setup, region, size);
  return true;
}

function* feed(ctx: SimContext, setup: Setup, region: Region): Plan {
  const server = pickServer(ctx, setup);
  yield* toApp(region, server, setup, ONE_WAY[region], "read", true);
  yield take(`app-${server}.workers`, WAIT.feed);
  yield take(`app-${server}.cores`, WAIT.feed);
  yield work(`app-${server}`, jitter(ctx.random, FEED_CPU));
  yield give(`app-${server}.cores`);
  yield work(`app-${server}`, jitter(ctx.random, FEED_DB));
  yield give(`app-${server}.workers`);
  yield* fromApp(region, server, setup, ONE_WAY[region] + FEED_MB / DOWNLINK_MB_S, "read", false);
  return true;
}

const connect = (ctx: SimContext, oneWay: number): number => (ctx.random() < NEW_CONNECTION ? oneWay * HANDSHAKE_LEGS : 0);

function* photoFromDisk(ctx: SimContext, setup: Setup, region: Region): Plan {
  const server = pickServer(ctx, setup);
  const id = pickPhoto(ctx);
  yield* toApp(region, server, setup, jitter(ctx.random, ONE_WAY[region]) + connect(ctx, ONE_WAY[region]), "read", true);
  yield take(`app-${server}.workers`, WAIT.photo);
  yield* roundTrip(`app-${server}`, `disk-${server}`, DISK_READ, ACK, "read", true, false);
  const found = setup.servers === 1 || state(ctx).photos[id] === server;
  yield give(`app-${server}.workers`);
  yield* fromApp(region, server, setup, ONE_WAY[region] + (found ? THUMB_MB / DOWNLINK_MB_S : 0), found ? "read" : "fail", false);
  return found;
}

function* photoFromBucket(ctx: SimContext, region: Region): Plan {
  yield move(region, "bucket", jitter(ctx.random, ONE_WAY[region]) + connect(ctx, ONE_WAY[region]), "read", true);
  ctx.count("bucket.read");
  yield work("bucket", jitter(ctx.random, BUCKET_READ));
  yield move("bucket", region, jitter(ctx.random, ONE_WAY[region]) + THUMB_MB / DOWNLINK_MB_S, "read");
  return true;
}

function* photoThroughEdge(ctx: SimContext, region: Region): Plan {
  const edge = `edge-${region}`;
  const id = pickPhoto(ctx);
  const cache = state(ctx).caches[region];
  yield move(region, edge, jitter(ctx.random, TO_EDGE) + connect(ctx, TO_EDGE), "read", true);
  if (cache.has(id)) {
    cache.delete(id);
    cache.set(id, true);
    ctx.count(`${edge}.hit`);
    yield work(edge, EDGE_READ);
    yield move(edge, region, jitter(ctx.random, TO_EDGE) + THUMB_MB / DOWNLINK_MB_S, "hit");
    return true;
  }
  ctx.count(`${edge}.miss`);
  ctx.count("bucket.read");
  yield move(edge, "bucket", jitter(ctx.random, EDGE_TO_BUCKET[region]), "read", true);
  yield work("bucket", jitter(ctx.random, BUCKET_READ));
  yield move("bucket", edge, jitter(ctx.random, EDGE_TO_BUCKET[region]) + THUMB_MB / IN_REGION_MB_S, "read");
  cache.set(id, true);
  if (cache.size > CACHE_SIZE) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  yield move(edge, region, jitter(ctx.random, TO_EDGE) + THUMB_MB / DOWNLINK_MB_S, "read");
  return true;
}

function photo(ctx: SimContext, setup: Setup, region: Region): Plan {
  if (setup.files === "disk") return photoFromDisk(ctx, setup, region);
  return setup.cdn ? photoThroughEdge(ctx, region) : photoFromBucket(ctx, region);
}

function sources(setup: Setup, people: number): Source[] {
  const rate = (perDay: number, region: Region): number => ((people * perDay * PEAK) / DAY) * (region === "far" ? FAR_SHARE : 1 - FAR_SHARE);
  return (["near", "far"] as const).flatMap((region): Source[] => [
    {
      kind: "upload",
      paint: "upload",
      rate: rate(PER_PERSON_DAY.upload, region),
      plan: (ctx) => (setup.uploads === "app" ? uploadThroughApp(ctx, setup, region) : uploadDirect(ctx, setup, region)),
    },
    { kind: "feed", paint: "read", rate: rate(PER_PERSON_DAY.feed, region), plan: (ctx) => feed(ctx, setup, region) },
    { kind: `photo-${region}`, paint: "read", rate: rate(PER_PERSON_DAY.photo, region), plan: (ctx) => photo(ctx, setup, region) },
  ]);
}

function layout(setup: Setup): Layout {
  const two = setup.servers === 2;
  const servers: Server[] = two ? ["a", "b"] : ["a"];
  const pieces = ["near", "far", ...servers.map((s) => `app-${s}`)];
  const wires: [string, string][] = two ? [["near", "lb"], ["far", "lb"], ["lb", "app-a"], ["lb", "app-b"]] : [["near", "app-a"], ["far", "app-a"]];
  if (two) pieces.push("lb");
  if (setup.files === "disk") {
    for (const s of servers) {
      pieces.push(`disk-${s}`);
      wires.push([`app-${s}`, `disk-${s}`]);
    }
    return { pieces, wires };
  }
  pieces.push("bucket");
  if (setup.uploads === "app" || setup.thumbs === "inline") for (const s of servers) wires.push([`app-${s}`, "bucket"]);
  if (setup.uploads === "direct" || !setup.cdn) wires.push(["near", "bucket"], ["far", "bucket"]);
  if (setup.thumbs === "queue") {
    pieces.push("queue", "thumbs");
    wires.push(...servers.map((s): [string, string] => [`app-${s}`, "queue"]), ["queue", "thumbs"], ["thumbs", "bucket"]);
  }
  if (setup.cdn) {
    pieces.push("edge-near", "edge-far");
    wires.push(["near", "edge-near"], ["far", "edge-far"], ["edge-near", "bucket"], ["edge-far", "bucket"]);
  }
  return { pieces, wires };
}

const count = (n: number): string => {
  if (n >= 9_950) return `${Math.round(n / 1000)}k`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
};

function server(id: Server): (snap: Snapshot) => Reading[] {
  return (snap) => {
    const workers = snap.pools[`app-${id}.workers`];
    const cores = snap.pools[`app-${id}.cores`];
    if (!workers || !cores) return [];
    const hot = (use: number, waiting: number): Reading["tone"] => (use > HOT_USE || waiting > HOT_QUEUE ? "hot" : undefined);
    return [
      { label: "workers", text: `${Math.round(workers.use * workers.size)}/${workers.size}`, fill: workers.use, tone: hot(workers.use, workers.waiting) },
      { label: "cores", text: `${Math.round(cores.use * 100)}%`, fill: cores.use, tone: hot(cores.use, cores.waiting) },
    ];
  };
}

function edge(region: Region): (snap: Snapshot) => Reading[] {
  return (snap) => {
    const hits = snap.rates[`edge-${region}.hit`] ?? 0;
    const misses = snap.rates[`edge-${region}.miss`] ?? 0;
    const share = hits + misses > 0 ? hits / (hits + misses) : 0;
    return [{ label: "hits", text: `${Math.round(share * 100)}%`, fill: share, tone: "hit" }];
  };
}

export const model: Model<Setup> = {
  seed: 20_261_205,
  pools: POOLS,
  sources,
  layout,
  readings: {
    "app-a": server("a"),
    "app-b": server("b"),
    bucket: (snap) => [
      { label: "reads", text: `${count(snap.rates["bucket.read"] ?? 0)}/s`, tone: "read" },
      { label: "writes", text: `${count(snap.rates["bucket.write"] ?? 0)}/s`, tone: "upload" },
    ],
    queue: (snap) => [{ label: "waiting", text: count(snap.pools.thumbs?.waiting ?? 0), tone: (snap.pools.thumbs?.waiting ?? 0) > 40 ? "hot" : "job" }],
    thumbs: (snap) => {
      const pool = snap.pools.thumbs;
      if (!pool) return [];
      return [{ label: "workers", text: `${Math.round(pool.use * pool.size)}/${pool.size}`, fill: pool.use, tone: "job" }];
    },
    "edge-near": edge("near"),
    "edge-far": edge("far"),
  },
};
