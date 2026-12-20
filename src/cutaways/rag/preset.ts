import type { SearchMode } from "./pipeline.ts";
import type { InstructionsId, Order } from "./prompt.ts";

export type Panel = "corpus" | "index" | "ranking" | "prompt";

export type ListId = "keyword" | "vector" | "fused" | "reranked";

export interface RagPreset {
  readonly question: string;
  readonly chunking?: string;
  readonly search?: SearchMode;
  readonly rerank?: boolean;
  readonly k?: number;
  readonly candidates?: number;
  readonly budget?: number;
  readonly order?: Order;
  readonly dedupe?: boolean;
  readonly merge?: boolean;
  readonly parents?: boolean;
  readonly instructions?: InstructionsId;
  readonly dates?: boolean;
  readonly fullInstructions?: boolean;
  readonly lists?: readonly ListId[];
  readonly pair?: readonly [ListId, ListId];
  readonly emphasis?: Panel | null;
  readonly panel?: Panel;
}
