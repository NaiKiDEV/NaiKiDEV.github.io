export const K1 = 1.2;
export const B = 0.75;

export function terms(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

export interface Bm25Index {
  readonly k1: number;
  readonly b: number;
  readonly count: number;
  readonly avgLength: number;
  readonly lengths: readonly number[];
  readonly freqs: readonly ReadonlyMap<string, number>[];
  readonly df: ReadonlyMap<string, number>;
}

export function bm25Index(texts: readonly string[], k1 = K1, b = B): Bm25Index {
  const df = new Map<string, number>();
  const freqs: Map<string, number>[] = [];
  const lengths: number[] = [];
  for (const text of texts) {
    const tf = new Map<string, number>();
    const words = terms(text);
    for (const w of words) tf.set(w, (tf.get(w) ?? 0) + 1);
    for (const w of tf.keys()) df.set(w, (df.get(w) ?? 0) + 1);
    freqs.push(tf);
    lengths.push(words.length);
  }
  const total = lengths.reduce((a, n) => a + n, 0);
  return { k1, b, count: texts.length, avgLength: texts.length ? total / texts.length : 0, lengths, freqs, df };
}

export function idf(index: Bm25Index, term: string): number {
  const n = index.df.get(term) ?? 0;
  return Math.log(1 + (index.count - n + 0.5) / (n + 0.5));
}

export function bm25Scores(index: Bm25Index, query: string): number[] {
  const q = [...new Set(terms(query))];
  const weights = q.map((t) => idf(index, t));
  return index.freqs.map((tf, i) => {
    const norm = index.k1 * (1 - index.b + (index.b * index.lengths[i]) / (index.avgLength || 1));
    let score = 0;
    q.forEach((t, j) => {
      const f = tf.get(t) ?? 0;
      if (f) score += (weights[j] * f * (index.k1 + 1)) / (f + norm);
    });
    return score;
  });
}

export function matchedTerms(index: Bm25Index, doc: number, query: string): string[] {
  return [...new Set(terms(query))].filter((t) => index.freqs[doc].has(t));
}

export interface TermPart {
  readonly term: string;
  readonly weight: number;
  readonly count: number;
  readonly score: number;
}

export function bm25Parts(index: Bm25Index, doc: number, query: string): TermPart[] {
  const norm = index.k1 * (1 - index.b + (index.b * index.lengths[doc]) / (index.avgLength || 1));
  return matchedTerms(index, doc, query)
    .map((term) => {
      const weight = idf(index, term);
      const count = index.freqs[doc].get(term) ?? 0;
      return { term, weight, count, score: (weight * count * (index.k1 + 1)) / (count + norm) };
    })
    .sort((a, b) => b.score - a.score);
}
