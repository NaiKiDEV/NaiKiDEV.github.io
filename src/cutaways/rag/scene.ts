import type { Run } from "./pipeline.ts";
import type { ListId } from "./preset.ts";
import type { Ranked } from "./rank.ts";
import type { Corpus, Variant } from "./types.ts";

export interface ViewState {
  readonly corpus: Corpus;
  readonly run: Run;
  readonly lists: readonly ListId[];
  readonly hover: number | null;
  readonly terms: ReadonlySet<string>;
  readonly fullInstructions?: boolean;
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

export function defaultLists(run: Run): ListId[] {
  const s = run.settings;
  const out: ListId[] = s.search === "hybrid" ? ["keyword", "vector", "fused"] : [s.search];
  if (s.rerank) out.push("reranked");
  return out;
}

export function chunkLabel(corpus: Corpus, variant: Variant, i: number): string {
  const c = variant.chunks[i];
  return `${corpus.docs[c.doc].short} ${c.n + 1}`;
}

export interface Segment {
  readonly head: boolean;
  readonly text: string;
}

export function segments(raw: string): Segment[] {
  const out: Segment[] = [];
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

export function chunkSegments(corpus: Corpus, variant: Variant, i: number): Segment[] {
  const c = variant.chunks[i];
  return segments(corpus.docs[c.doc].text.slice(c.start, c.end));
}

export function plainText(segs: readonly Segment[]): string {
  return segs.map((s) => (s.head ? `${s.text}.` : s.text)).join(" ");
}

const rendered = new WeakMap<HTMLElement, string>();

export function renderSegments(el: HTMLElement, segs: readonly Segment[]): void {
  const key = segs.map((s) => `${s.head ? 1 : 0}${s.text}`).join("\n");
  if (rendered.get(el) === key) return;
  rendered.set(el, key);
  el.replaceChildren(
    ...segs.map((s) => {
      const span = document.createElement("span");
      span.className = s.head ? "rag-xhead" : "rag-xbody";
      span.textContent = s.text;
      return span;
    }),
  );
}

export function headingPath(corpus: Corpus, variant: Variant, i: number): string {
  const c = variant.chunks[i];
  return corpus.structures[c.doc].sections[c.section].path.join(", ");
}

export type PromptStatus = { kind: "source"; n: number } | { kind: "left"; rank: number } | null;

export function promptStatus(run: Run, chunk: number): PromptStatus {
  const s = run.prompt.sources.find((x) => x.chunks.includes(chunk));
  if (s) return { kind: "source", n: s.n };
  const l = run.prompt.leftOut.find((x) => x.chunk === chunk);
  return l ? { kind: "left", rank: l.rank } : null;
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
