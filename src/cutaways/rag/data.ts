import { parseStructure, sectionAt } from "./structure.ts";
import { decodeTokens } from "./tokens.ts";
import type { Chunk, ChunkingSpec, Corpus, Doc, ModelInfo, Passage, PassageKind, Question, Variant } from "./types.ts";
import { dequantize, unpackBytes, unpackUnit } from "./vector.ts";

export interface CorpusFile {
  readonly model: ModelInfo;
  readonly docs: readonly { id: string; short: string; title: string; updated: string; text: string; tokens: string }[];
  readonly questions: readonly { id: string; text: string; tokens: number; passages: readonly (readonly [number, number, number, string])[]; vector: string; scale: number; xy: readonly [number, number] }[];
  readonly strings: Readonly<Record<string, number>>;
}

export interface VariantFile {
  readonly spec: ChunkingSpec;
  readonly chunks: readonly (readonly number[])[];
  readonly vectors: string;
  readonly scales: readonly number[];
  readonly xy: string;
  readonly rerankScale: number;
  readonly rerank: Readonly<Record<string, string>>;
}

export interface VariantsFile {
  readonly variants: readonly VariantFile[];
}

export function loadDocs(file: CorpusFile): Doc[] {
  return file.docs.map((d) => ({ id: d.id, short: d.short, title: d.title, updated: d.updated, text: d.text, tokens: decodeTokens(d.tokens, d.text.length) }));
}

export function loadCorpus(file: CorpusFile, variants: VariantsFile): Corpus {
  const docs = loadDocs(file);
  const structures = docs.map((d) => parseStructure(d.text));
  const dims = file.model.dims;
  const questions: Question[] = file.questions.map((q) => ({
    id: q.id,
    text: q.text,
    tokens: q.tokens,
    passages: q.passages.map(([doc, start, end, kind]): Passage => ({ doc, start, end, kind: kind as PassageKind })),
    vector: dequantize(q.vector, [q.scale], dims)[0],
    x: q.xy[0],
    y: q.xy[1],
  }));
  const loaded: Variant[] = variants.variants.map((v) => {
    const counters = new Map<number, number>();
    const chunks: Chunk[] = v.chunks.map(([doc, start, end, ps, pe]) => {
      const n = counters.get(doc) ?? 0;
      counters.set(doc, n + 1);
      return { doc, n, start, end, section: sectionAt(structures[doc], start), parent: ps === undefined ? null : { start: ps, end: pe } };
    });
    const flat = unpackUnit(v.xy);
    const rerank = new Map<string, Float32Array>();
    for (const [id, data] of Object.entries(v.rerank)) rerank.set(id, unpackBytes(data, v.rerankScale));
    return {
      spec: v.spec,
      chunks,
      vectors: dequantize(v.vectors, v.scales, dims),
      xy: chunks.map((_, i) => ({ x: flat[i * 2], y: flat[i * 2 + 1] })),
      rerank,
    };
  });
  return { model: file.model, docs, structures, questions, variants: loaded, strings: file.strings };
}
