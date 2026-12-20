import type { TopicId } from "../../data/topics";
import type { SeriesId } from "./series";

export interface Snippet {
  readonly lang: string;
  readonly code: string;
}

export interface CutawaySection<P = unknown> {
  readonly id: string;
  readonly title: string;
  readonly body: readonly string[];
  readonly snippet?: Snippet;
  readonly preset?: P;
  readonly focus?: readonly string[];
}

export interface Cutaway<P = unknown> {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  readonly topics: readonly TopicId[];
  readonly series?: SeriesId;
  readonly order: number;
  readonly intro: readonly string[];
  readonly visual: { readonly label: string };
  readonly sections: readonly CutawaySection<P>[];
  readonly related?: readonly { readonly label: string; readonly href: string }[];
}

export interface CutawayLink {
  readonly slug: string;
  readonly title: string;
  readonly href: string;
}

export interface CutawayNav {
  readonly series: { readonly title: string; readonly pages: readonly (CutawayLink & { readonly current: boolean })[] } | null;
  readonly previous: CutawayLink | null;
  readonly next: CutawayLink | null;
}

export interface VisualHost {
  readonly root: HTMLElement;
  announce(text: string): void;
}

export interface Visual<P = unknown> {
  mount(host: VisualHost): void;
  apply(preset: P): void;
  focus?(ids: readonly string[], on: boolean): void;
}
