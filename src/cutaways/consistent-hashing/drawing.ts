import type { View } from "./cluster.ts";
import { drawDisc, nearestOnDisc } from "./disc-view.ts";
import { drawLanes, nearestInLanes } from "./lanes-view.ts";
import type { Term } from "./preset.ts";
import { drawSlots, nearestInSlots } from "./slots-view.ts";
import type { Surface } from "./surface.ts";

export interface Paint {
  readonly view: View;
  readonly key: number;
  readonly picked: string | null;
  readonly t: number;
  readonly walk: number;
  has(term: Term): boolean;
  lit(terms: readonly Term[]): number;
  inRange(index: number): boolean;
}

export function draw(s: Surface, p: Paint): void {
  if (!s.ready) return;
  s.clear();
  const { method } = p.view.after.settings;
  if (method === "ring") drawDisc(s, p);
  else if (method === "slots") drawSlots(s, p);
  else drawLanes(s, p);
}

export function nearest(s: Surface, p: Paint, x: number, y: number): number {
  const { method } = p.view.after.settings;
  if (method === "ring") return nearestOnDisc(s.width, s.height, x, y);
  if (method === "slots") return nearestInSlots(p, s.width, s.height, x, y);
  return nearestInLanes(p, s.width, s.height, x, y);
}
