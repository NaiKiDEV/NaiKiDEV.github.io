import type { TopicId } from "../data/topics";
import { META as rooms } from "./rooms/copy";

export interface Grow {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  readonly topics: readonly TopicId[];
  readonly stages: number;
}

export const GROWS: readonly Grow[] = [rooms];
