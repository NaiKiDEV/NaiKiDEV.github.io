import type { Sim } from "./sim";
import type { Layout } from "./types";

export interface Scenery {
  step: number;
  layout: Layout;
  variants: readonly Layout[];
  counts: Readonly<Record<string, number>>;
  added: readonly string[];
}

export interface View {
  ready(): boolean;
  show(scenery: Scenery): void;
  setHot(ids: ReadonlySet<string>): void;
  attach(sim: Sim): void;
  detach(): void;
  frame(dt: number, rawDt: number): void;
  resize(): void;
  refit(): void;
  dispose(): void;
}
