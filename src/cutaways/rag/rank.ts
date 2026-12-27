export interface Ranked {
  readonly chunk: number;
  readonly score: number;
  readonly rank: number;
}

export const RRF_K = 60;

export function rankScores(scores: readonly number[], keep: (i: number) => boolean = () => true): Ranked[] {
  const order = scores
    .map((score, chunk) => ({ chunk, score }))
    .filter((x) => keep(x.chunk))
    .sort((a, b) => b.score - a.score || a.chunk - b.chunk);
  return order.map((x, i) => ({ chunk: x.chunk, score: x.score, rank: i + 1 }));
}

export function rrf(lists: readonly (readonly Ranked[])[], k = RRF_K): Ranked[] {
  const score = new Map<number, number>();
  const best = new Map<number, number>();
  for (const list of lists) {
    for (const r of list) {
      score.set(r.chunk, (score.get(r.chunk) ?? 0) + 1 / (k + r.rank));
      best.set(r.chunk, Math.min(best.get(r.chunk) ?? Infinity, r.rank));
    }
  }
  return [...score.entries()]
    .sort((a, b) => b[1] - a[1] || (best.get(a[0]) ?? 0) - (best.get(b[0]) ?? 0) || a[0] - b[0])
    .map(([chunk, s], i) => ({ chunk, score: s, rank: i + 1 }));
}

export function rerank(candidates: readonly Ranked[], scores: ArrayLike<number>): Ranked[] {
  return [...candidates]
    .sort((a, b) => scores[b.chunk] - scores[a.chunk] || a.rank - b.rank)
    .map((r, i) => ({ chunk: r.chunk, score: scores[r.chunk], rank: i + 1 }));
}

export function rankOf(list: readonly Ranked[], chunk: number): number | null {
  return list.find((r) => r.chunk === chunk)?.rank ?? null;
}

export interface RrfPart {
  readonly rank: number;
  readonly score: number;
}

export function rrfParts(lists: readonly (readonly Ranked[])[], chunk: number, k = RRF_K): (RrfPart | null)[] {
  return lists.map((list) => {
    const rank = rankOf(list, chunk);
    return rank === null ? null : { rank, score: 1 / (k + rank) };
  });
}
