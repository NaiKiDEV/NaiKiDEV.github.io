import type { TopicId } from "../data/topics";
import { META as tanstackQueryStaleness } from "./tanstack-query-staleness/meta.ts";

export interface Reading {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  readonly library: string;
  readonly topics: readonly TopicId[];
}

export const READINGS: readonly Reading[] = [tanstackQueryStaleness];
