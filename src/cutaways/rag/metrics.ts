import type { Ranked } from "./rank.ts";
import { lowerBound } from "./tokens.ts";
import type { Chunk, Doc, Passage, Span } from "./types.ts";

export const MIN_OVERLAP = 12;

export interface DocSpan extends Span {
  readonly doc: number;
}

function solid(text: string, start: number, end: number): number {
  let n = 0;
  for (let i = start; i < end; i++) if (!/\s/.test(text[i])) n++;
  return n;
}

export function overlap(text: string, a: Span, b: Span): number {
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.end, b.end);
  return end > start ? solid(text, start, end) : 0;
}

export function touches(docs: readonly Doc[], chunk: DocSpan, passage: Passage): boolean {
  if (chunk.doc !== passage.doc) return false;
  const text = docs[passage.doc].text;
  const need = Math.min(MIN_OVERLAP, solid(text, passage.start, passage.end));
  return overlap(text, chunk, passage) >= need;
}

export function relevantChunks(docs: readonly Doc[], chunks: readonly Chunk[], passages: readonly Passage[], kind: Passage["kind"] = "answer"): Set<number> {
  const out = new Set<number>();
  const wanted = passages.filter((p) => p.kind === kind);
  chunks.forEach((c, i) => {
    if (wanted.some((p) => touches(docs, c, p))) out.add(i);
  });
  return out;
}

export function covered(docs: readonly Doc[], passage: Passage, spans: readonly DocSpan[]): number {
  const text = docs[passage.doc].text;
  const mine = spans.filter((s) => s.doc === passage.doc);
  let total = 0;
  let hit = 0;
  for (let i = passage.start; i < passage.end; i++) {
    if (/\s/.test(text[i])) continue;
    total++;
    if (mine.some((s) => s.start <= i && i < s.end)) hit++;
  }
  return total ? hit / total : 0;
}

export interface Recall {
  readonly found: number;
  readonly total: number;
  readonly partial: number;
}

export function recall(docs: readonly Doc[], passages: readonly Passage[], spans: readonly DocSpan[]): Recall {
  const answers = passages.filter((p) => p.kind === "answer");
  let found = 0;
  let partial = 0;
  for (const p of answers) {
    const c = covered(docs, p, spans);
    if (c >= 1) found++;
    else if (c > 0) partial++;
  }
  return { found, total: answers.length, partial };
}

export function firstRelevant(list: readonly Ranked[], relevant: ReadonlySet<number>): number | null {
  return list.find((r) => relevant.has(r.chunk))?.rank ?? null;
}

export function answerTokens(docs: readonly Doc[], passages: readonly Passage[], spans: readonly DocSpan[]): boolean[] {
  const out: boolean[] = [];
  for (const p of passages) {
    if (p.kind !== "answer") continue;
    const mine = spans.filter((s) => s.doc === p.doc);
    const { starts } = docs[p.doc].tokens;
    for (let i = lowerBound(docs[p.doc].tokens, p.start); i < starts.length && starts[i] < p.end; i++) out.push(mine.some((s) => s.start <= starts[i] && starts[i] < s.end));
  }
  return out;
}
