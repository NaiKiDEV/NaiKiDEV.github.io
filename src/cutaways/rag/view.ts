import type { Ink, Rect } from "./ink.ts";
import type { ViewState } from "./scene.ts";

export type ShowMode = "enter" | "update" | "play";

export interface Hit {
  readonly chunk: number | null;
  readonly doc: number | null;
}

export interface View {
  resize(width: number, height: number, compact: boolean): void;
  extent(): number;
  show(v: ViewState, now: number, mode: ShowMode): void;
  touch(v: ViewState): void;
  draw(ink: Ink, now: number): void;
  busy(now: number): boolean;
  hit(x: number, y: number): Hit | null;
  anchor(chunk: number): Rect | null;
  describe(): string;
}

export interface Zone extends Rect {
  readonly hit: Hit;
}

export function zoneAt(zones: readonly Zone[], x: number, y: number): Hit | null {
  for (let i = zones.length - 1; i >= 0; i--) {
    const z = zones[i];
    if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) return z.hit;
  }
  return null;
}
