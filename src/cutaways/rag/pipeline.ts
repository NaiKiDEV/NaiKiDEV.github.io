import { bm25Index, bm25Scores, type Bm25Index } from "./bm25.ts";
import { embedText } from "./chunk.ts";
import { firstRelevant, recall, relevantChunks, type DocSpan, type Recall } from "./metrics.ts";
import { assemblePrompt, type InstructionsId, type Order, type Prompt } from "./prompt.ts";
import { rankScores, rerank, rrf, type Ranked } from "./rank.ts";
import type { Corpus, Question, Variant } from "./types.ts";
import { similarities } from "./vector.ts";

export type SearchMode = "vector" | "keyword" | "hybrid";

export interface Settings {
  readonly question: string;
  readonly chunking: string;
  readonly search: SearchMode;
  readonly rerank: boolean;
  readonly k: number;
  readonly candidates: number;
  readonly budget: number;
  readonly order: Order;
  readonly dedupe: boolean;
  readonly merge: boolean;
  readonly parents: boolean;
  readonly instructions: InstructionsId;
  readonly dates: boolean;
}

export const DEFAULTS: Settings = {
  question: "doors",
  chunking: "sections",
  search: "vector",
  rerank: false,
  k: 5,
  candidates: 20,
  budget: 1000,
  order: "rank",
  dedupe: false,
  merge: false,
  parents: false,
  instructions: "grounded",
  dates: false,
};

export interface Lists {
  readonly vector: readonly Ranked[];
  readonly keyword: readonly Ranked[];
  readonly fused: readonly Ranked[] | null;
  readonly reranked: readonly Ranked[] | null;
}

export interface Run {
  readonly settings: Settings;
  readonly variant: Variant;
  readonly question: Question;
  readonly similarity: readonly number[];
  readonly keywordScores: readonly number[];
  readonly lists: Lists;
  readonly final: readonly Ranked[];
  readonly top: readonly Ranked[];
  readonly relevant: ReadonlySet<number>;
  readonly outdated: ReadonlySet<number>;
  readonly recall: Recall;
  readonly promptRecall: Recall;
  readonly firstRelevant: number | null;
  readonly prompt: Prompt;
}

export class RagEngine {
  readonly corpus: Corpus;
  private readonly texts = new Map<string, string[]>();
  private readonly indexes = new Map<string, Bm25Index>();

  constructor(corpus: Corpus) {
    this.corpus = corpus;
  }

  variant(id: string): Variant {
    const v = this.corpus.variants.find((x) => x.spec.id === id);
    if (!v) throw new Error(`Unknown chunking ${id}`);
    return v;
  }

  question(id: string): Question {
    const q = this.corpus.questions.find((x) => x.id === id);
    if (!q) throw new Error(`Unknown question ${id}`);
    return q;
  }

  embeddedTexts(id: string): string[] {
    let t = this.texts.get(id);
    if (!t) {
      const v = this.variant(id);
      const { docs, structures } = this.corpus;
      t = v.chunks.map((c) => embedText(docs[c.doc], structures[c.doc], c, v.spec.headers));
      this.texts.set(id, t);
    }
    return t;
  }

  index(id: string): Bm25Index {
    let ix = this.indexes.get(id);
    if (!ix) {
      ix = bm25Index(this.embeddedTexts(id));
      this.indexes.set(id, ix);
    }
    return ix;
  }

  run(settings: Settings): Run {
    const variant = this.variant(settings.chunking);
    const question = this.question(settings.question);
    const { docs, strings } = this.corpus;
    const similarity = similarities(question.vector, variant.vectors);
    const keywordScores = bm25Scores(this.index(settings.chunking), question.text);
    const vector = rankScores(similarity);
    const keyword = rankScores(keywordScores, (i) => keywordScores[i] > 0);
    const n = Math.max(settings.candidates, settings.k);
    const fused = settings.search === "hybrid" ? rrf([vector.slice(0, n), keyword.slice(0, n)]) : null;
    const base = settings.search === "keyword" ? keyword : settings.search === "hybrid" ? (fused ?? []) : vector;
    const scores = variant.rerank.get(question.id);
    const reranked = settings.rerank && scores ? rerank(base.slice(0, n), scores) : null;
    const final = reranked ?? base;
    const top = final.slice(0, settings.k);
    const relevant = relevantChunks(docs, variant.chunks, question.passages, "answer");
    const outdated = relevantChunks(docs, variant.chunks, question.passages, "outdated");
    const spanOf = (i: number): DocSpan => {
      const c = variant.chunks[i];
      const s = settings.parents && c.parent ? c.parent : c;
      return { doc: c.doc, start: s.start, end: s.end };
    };
    const prompt = assemblePrompt(docs, variant.chunks, top, question, strings, {
      budget: settings.budget,
      order: settings.order,
      dedupe: settings.dedupe,
      merge: settings.merge,
      parents: settings.parents,
      instructions: settings.instructions,
      dates: settings.dates,
    });
    const promptSpans: DocSpan[] = prompt.sources.flatMap((s) => s.spans.map((sp) => ({ doc: s.doc, start: sp.start, end: sp.end })));
    return {
      settings,
      variant,
      question,
      similarity,
      keywordScores,
      lists: { vector, keyword, fused, reranked },
      final,
      top,
      relevant,
      outdated,
      recall: recall(docs, question.passages, top.map((r) => spanOf(r.chunk))),
      promptRecall: recall(docs, question.passages, promptSpans),
      firstRelevant: firstRelevant(final, relevant),
      prompt,
    };
  }
}
