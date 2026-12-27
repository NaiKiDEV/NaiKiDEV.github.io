import type { TopicId } from "../../data/topics.ts";
import type { SeriesId } from "./series.ts";

export interface Guide {
  readonly slug: string;
  readonly series: SeriesId;
  readonly order: number;
  readonly title: string;
  readonly short?: string;
  readonly summary: string;
  readonly topics: readonly TopicId[];
}

export interface GuideLink {
  readonly slug: string;
  readonly title: string;
  readonly href: string;
}

export interface SeriesNav {
  readonly id: SeriesId;
  readonly title: string;
  readonly pages: readonly (GuideLink & { readonly short: string; readonly current: boolean })[];
  readonly previous: GuideLink | null;
  readonly next: GuideLink | null;
}
