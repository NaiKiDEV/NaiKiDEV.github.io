import type { Snap } from "../bench/queries";

export interface Span {
  readonly from: number;
  readonly to: number;
}

export interface Age extends Span {
  readonly landed: number;
  readonly stale: boolean;
  readonly version: number;
}

export interface Fetching extends Span {
  readonly paused: boolean;
}

export interface Watching extends Span {
  readonly name: string;
  readonly stale: boolean;
}

export interface Limit extends Span {
  readonly ms: number | null;
}

export interface Countdown extends Span {
  readonly due: number;
}

export interface Track {
  readonly ages: readonly Age[];
  readonly fetches: readonly Fetching[];
  readonly watching: readonly Watching[];
  readonly limits: readonly Limit[];
  readonly gc: readonly Countdown[];
  readonly removed: readonly number[];
}

export interface Moment {
  readonly t: number;
  readonly staleTime: number;
  readonly snap: Snap;
}

const NEAR = 160;

export type Run<V> = Span & { readonly value: V };

export function runsOf<V>(
  moments: readonly Moment[],
  pick: (moment: Moment) => V | null,
  keyOf: (value: V) => string,
  end: number,
  snap: (t: number) => number = (t) => t,
): readonly Run<V>[] {
  const out: { from: number; to: number; value: V; key: string }[] = [];
  moments.forEach((moment, i) => {
    const value = pick(moment);
    if (value === null) return;
    const following = moments[i + 1];
    const to = following ? snap(following.t) : end;
    const from = i === 0 ? moment.t : snap(moment.t);
    const key = keyOf(value);
    const last = out[out.length - 1];
    if (last && last.key === key && last.to === from) last.to = to;
    else out.push({ from, to, value, key });
  });
  return out.map(({ from, to, value }) => ({ from, to, value }));
}

function snapper(moments: readonly Moment[], marks: readonly number[]): (t: number) => number {
  const exact = new Set(marks);
  for (const { snap, staleTime } of moments) {
    if (!snap.hasData) continue;
    exact.add(snap.updatedAt);
    if (Number.isFinite(staleTime)) exact.add(snap.updatedAt + staleTime);
  }
  const sorted = [...exact].sort((a, b) => b - a);
  return (t) => sorted.find((c) => c <= t && t - c < NEAR) ?? t;
}

export function trackOf(moments: readonly Moment[], names: readonly string[], marks: readonly number[], end: number): Track {
  const snap = snapper(moments, marks);
  const ages = runsOf(
    moments,
    ({ snap: s }) => (s.exists && s.hasData ? { landed: s.updatedAt, stale: s.stale, version: s.version ?? 0 } : null),
    (v) => `${v.landed}:${v.stale}`,
    end,
    snap,
  );
  const fetches = runsOf(moments, ({ snap: s }) => (s.exists && s.fetch !== "idle" ? s.fetch : null), (v) => v, end, snap);
  const watching = names.flatMap((name) =>
    runsOf(moments, ({ snap: s }) => s.watching.find((w) => w.name === name) ?? null, (v) => `${v.stale}`, end, snap),
  );
  const limits = runsOf(moments, ({ snap: s, staleTime }) => (s.exists ? staleTime : null), String, end, snap);
  const gc = runsOf(moments, ({ snap: s }) => (s.exists && s.observers === 0 && s.fetch === "idle" ? s.gcTime : null), String, end, snap);
  const removed = moments.flatMap((m, i) => (moments[i - 1]?.snap.exists && !m.snap.exists ? [snap(m.t)] : []));
  return {
    ages: ages.map(({ from, to, value }) => ({ from, to, ...value })),
    fetches: fetches.map(({ from, to, value }) => ({ from, to, paused: value === "paused" })),
    watching: watching.map(({ from, to, value }) => ({ from, to, ...value })),
    limits: limits.map(({ from, to, value }) => ({ from, to, ms: Number.isFinite(value) ? value : null })),
    gc: gc.map(({ from, to, value }) => ({ from, to, due: from + value })),
    removed,
  };
}

export function joined(spans: readonly Span[]): readonly Span[] {
  return spans.reduce<Span[]>((out, { from, to }) => {
    const last = out[out.length - 1];
    return last && last.to === from ? [...out.slice(0, -1), { from: last.from, to }] : [...out, { from, to }];
  }, []);
}

export interface Crossing {
  readonly t: number;
  readonly ms: number;
  readonly reached: boolean;
}

export function crossingsOf(track: Track, now: number): readonly Crossing[] {
  const lives = new Map<number, number>();
  for (const { landed, to } of track.ages) lives.set(landed, Math.max(lives.get(landed) ?? 0, to));
  return [...lives].flatMap(([landed, end]) =>
    track.limits.flatMap(({ from, to, ms }): readonly Crossing[] => {
      if (ms === null || ms === 0) return [];
      const t = landed + ms;
      const open = end >= now;
      const until = to >= now ? Infinity : to;
      if (t < from || t > until || (!open && t > end)) return [];
      return [{ t, ms, reached: t <= now }];
    }),
  );
}
