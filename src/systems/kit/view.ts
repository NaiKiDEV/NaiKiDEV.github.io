import type { Sim } from "./sim";
import type { Layout } from "./types";

export interface View {
  setLayout(layout: Layout, frame: readonly string[], fresh: readonly string[]): void;
  setHot(ids: ReadonlySet<string>): void;
  attach(sim: Sim): void;
  frame(dt: number, rawDt: number): void;
  resize(): void;
  dispose(): void;
}
