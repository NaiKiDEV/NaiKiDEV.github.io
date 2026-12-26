export const HALF = 50;
export const COUNT = 1200;
export const ADDED = 260;
export const K = 10;
export const QUERY_COUNT = 160;

export type Random = () => number;

export function random(seed: number): Random {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussian(rnd: Random): number {
  const u = 1 - rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Vectors {
  readonly xs: Float32Array;
  readonly ys: Float32Array;
  readonly count: number;
}

interface Cluster {
  readonly x: number;
  readonly y: number;
  readonly long: number;
  readonly short: number;
  readonly turn: number;
  readonly weight: number;
}

const CLUSTERS: readonly Cluster[] = [
  { x: -31, y: 27, long: 8.5, short: 4.5, turn: 0.5, weight: 17 },
  { x: -6, y: 33, long: 5, short: 3.2, turn: -0.3, weight: 9 },
  { x: 22, y: 30, long: 10, short: 3.6, turn: -0.6, weight: 15 },
  { x: -33, y: -8, long: 4.2, short: 7.5, turn: 0.2, weight: 12 },
  { x: -4, y: 4, long: 6.8, short: 5.2, turn: 0.9, weight: 16 },
  { x: 33, y: 2, long: 3.6, short: 7, turn: 0.25, weight: 11 },
  { x: -18, y: -33, long: 9.5, short: 3.4, turn: 0.25, weight: 13 },
  { x: 14, y: -20, long: 3.4, short: 3.4, turn: 0, weight: 7 },
];

const NEW_CLUSTER: Cluster = { x: 33, y: -33, long: 7.5, short: 5, turn: 0.6, weight: 1 };
const SPREAD_SHARE = 0.14;
const EDGE = HALF - 1.5;

function inside(p: Point): boolean {
  return Math.abs(p.x) <= EDGE && Math.abs(p.y) <= EDGE;
}

function fromCluster(c: Cluster, rnd: Random): Point {
  for (;;) {
    const a = gaussian(rnd) * c.long;
    const b = gaussian(rnd) * c.short;
    const p = { x: c.x + a * Math.cos(c.turn) - b * Math.sin(c.turn), y: c.y + a * Math.sin(c.turn) + b * Math.cos(c.turn) };
    if (inside(p)) return p;
  }
}

function sample(rnd: Random): Point {
  if (rnd() < SPREAD_SHARE) return { x: (rnd() * 2 - 1) * EDGE, y: (rnd() * 2 - 1) * EDGE };
  const total = CLUSTERS.reduce((n, c) => n + c.weight, 0);
  let pick = rnd() * total;
  for (const c of CLUSTERS) {
    pick -= c.weight;
    if (pick < 0) return fromCluster(c, rnd);
  }
  return fromCluster(CLUSTERS[0]!, rnd);
}

function pack(points: readonly Point[]): Vectors {
  return { xs: Float32Array.from(points, (p) => p.x), ys: Float32Array.from(points, (p) => p.y), count: points.length };
}

function many(n: number, make: () => Point): Point[] {
  return Array.from({ length: n }, make);
}

const base = random(11);
const original = many(COUNT, () => sample(base));
const later = random(29);
const added = many(ADDED, () => (later() < 0.88 ? fromCluster(NEW_CLUSTER, later) : sample(later)));

export const VECTORS: Vectors = pack(original);
export const ALL: Vectors = pack([...original, ...added]);

const asked = random(47);
export const QUERIES: readonly Point[] = many(QUERY_COUNT, () => sample(asked));

const askedLater = random(53);
export const LATER_QUERIES: readonly Point[] = QUERIES.map((q) =>
  askedLater() < ADDED / (COUNT * 0.75 + ADDED) ? fromCluster(NEW_CLUSTER, askedLater) : q,
);

const tags = random(71);
const TAG: Float32Array = Float32Array.from({ length: COUNT }, () => tags());

export const SHARES = [0.02, 0.1, 0.4] as const;
export type Share = (typeof SHARES)[number];

export function matches(share: number): Uint8Array {
  return Uint8Array.from(TAG, (t) => (t < share ? 1 : 0));
}

const removals = random(83);
export const DELETED: Uint8Array = Uint8Array.from({ length: COUNT + ADDED }, (_, i) => (i < COUNT && removals() < 0.25 ? 1 : 0));
export const LIVE: Uint8Array = DELETED.map((d) => 1 - d);

export function subset(v: Vectors, count: number): Vectors {
  return { xs: v.xs.subarray(0, count), ys: v.ys.subarray(0, count), count };
}
