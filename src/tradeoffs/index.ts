import type { TopicId } from "../data/topics";
import { META as liveUpdates } from "./live-updates/meta.ts";

export interface Tradeoff {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  readonly options: number;
  readonly topics: readonly TopicId[];
}

export const TRADEOFFS: readonly Tradeoff[] = [liveUpdates];
