import type { Run } from "./pipeline.ts";
import type { ListId } from "./preset.ts";
import type { Ranked } from "./rank.ts";
import type { Corpus, Variant } from "./types.ts";

export interface ViewState {
  readonly corpus: Corpus;
  readonly run: Run;
  readonly lists: readonly ListId[];
  readonly doc: number;
  readonly hover: number | null;
  readonly terms: ReadonlySet<string>;
}

export const LIST_LABEL: Record<ListId, string> = {
  keyword: "Keyword",
  vector: "Vector",
  fused: "Fused",
  reranked: "Reranked",
};

export const SCORE_LABEL: Record<ListId, string> = {
  vector: "similarity",
  keyword: "BM25",
  fused: "RRF",
  reranked: "score",
};

export function listOf(run: Run, id: ListId): readonly Ranked[] {
  const l = run.lists;
  if (id === "vector") return l.vector;
  if (id === "keyword") return l.keyword;
  if (id === "fused") return l.fused ?? [];
  return l.reranked ?? [];
}

export function finalList(run: Run): ListId {
  const s = run.settings;
  return s.rerank ? "reranked" : s.search === "hybrid" ? "fused" : s.search;
}

export function chunkLabel(corpus: Corpus, variant: Variant, i: number): string {
  const c = variant.chunks[i];
  return `${corpus.docs[c.doc].short} ${c.n + 1}`;
}

export interface TextPart {
  readonly head: boolean;
  readonly text: string;
}

export function segments(raw: string): TextPart[] {
  const out: TextPart[] = [];
  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t || /^\|[-| ]+\|?$/.test(t)) continue;
    const head = /^#{1,6} /.test(t);
    const text = (head ? t.replace(/^#{1,6} /, "") : t.replace(/^- /, "").replace(/\|/g, " ")).replace(/\s+/g, " ").trim();
    if (!text) continue;
    const last = out[out.length - 1];
    if (last && last.head === head) out[out.length - 1] = { head, text: `${last.text}${head ? ", " : " "}${text}` };
    else out.push({ head, text });
  }
  return out;
}

export function chunkText(corpus: Corpus, variant: Variant, i: number): string {
  const c = variant.chunks[i];
  return segments(corpus.docs[c.doc].text.slice(c.start, c.end))
    .map((s) => (s.head ? `${s.text}.` : s.text))
    .join(" ");
}

export function headingPath(corpus: Corpus, variant: Variant, i: number): string {
  const c = variant.chunks[i];
  return corpus.structures[c.doc].sections[c.section].path.join(", ");
}

export function formatScore(list: ListId, score: number): string {
  if (list === "vector") return score.toFixed(3);
  if (list === "fused") return score.toFixed(4);
  if (list === "reranked") return score.toFixed(1);
  return score.toFixed(2);
}

export function formatTokens(n: number): string {
  return n.toLocaleString("en-US");
}

export function belowCut(run: Run): Ranked | null {
  const k = run.settings.k;
  const first = run.firstRelevant;
  if (first !== null && first > k) return run.final[first - 1];
  return run.final[k] ?? null;
}

export function openDocument(run: Run): number {
  const best = run.final.find((r) => run.relevant.has(r.chunk));
  const passage = run.question.passages.find((p) => p.kind === "answer");
  if (best) return run.variant.chunks[best.chunk].doc;
  if (passage) return passage.doc;
  return run.variant.chunks[run.final[0].chunk].doc;
}
