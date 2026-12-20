export interface Span {
  readonly start: number;
  readonly end: number;
}

export interface TokenMap {
  readonly starts: readonly number[];
  readonly cont: readonly boolean[];
  readonly length: number;
}

export interface Doc {
  readonly id: string;
  readonly short: string;
  readonly title: string;
  readonly updated: string;
  readonly text: string;
  readonly tokens: TokenMap;
}

export type BlockKind = "title" | "heading" | "paragraph" | "item" | "table" | "row";

export interface Block extends Span {
  readonly kind: BlockKind;
  readonly level: number;
  readonly section: number;
}

export interface Section extends Span {
  readonly path: readonly string[];
  readonly heading: Span | null;
}

export interface Structure {
  readonly blocks: readonly Block[];
  readonly sections: readonly Section[];
}

export interface Chunk extends Span {
  readonly doc: number;
  readonly n: number;
  readonly section: number;
  readonly parent: Span | null;
}

export type ChunkingKind = "fixed" | "sections";

export interface ChunkingSpec {
  readonly id: string;
  readonly label: string;
  readonly kind: ChunkingKind;
  readonly size: number;
  readonly overlap: number;
  readonly headers: boolean;
  readonly parents: boolean;
}

export type PassageKind = "answer" | "outdated";

export interface Passage extends Span {
  readonly doc: number;
  readonly kind: PassageKind;
}

export interface Question {
  readonly id: string;
  readonly text: string;
  readonly tokens: number;
  readonly passages: readonly Passage[];
  readonly vector: Float32Array;
  readonly x: number;
  readonly y: number;
}

export interface Variant {
  readonly spec: ChunkingSpec;
  readonly chunks: readonly Chunk[];
  readonly vectors: readonly Float32Array[];
  readonly xy: readonly { readonly x: number; readonly y: number }[];
  readonly rerank: ReadonlyMap<string, Float32Array>;
}

export interface ModelInfo {
  readonly embedding: string;
  readonly reranker: string;
  readonly tokenizer: string;
  readonly dims: number;
  readonly inputLimit: number;
  readonly queryPrefix: string;
}

export interface Corpus {
  readonly model: ModelInfo;
  readonly docs: readonly Doc[];
  readonly structures: readonly Structure[];
  readonly questions: readonly Question[];
  readonly variants: readonly Variant[];
  readonly strings: Readonly<Record<string, number>>;
}
