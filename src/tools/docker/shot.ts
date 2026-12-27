import { easeInOut, part, type Clock } from "./clock.ts";
import { dotAt, type Layout, type Point } from "./layout.ts";
import type { Palette } from "./palette.ts";
import type { Shape } from "./pen.ts";
import type { Layer, Mark, Scene } from "./scene.ts";

export interface Shot {
  readonly scene: Scene;
  readonly layout: Layout;
  readonly clock: Clock;
  readonly built: boolean;
  readonly t: number;
  readonly pointed: number;
  readonly lit: ReadonlySet<number> | null;
  readonly litFiles: ReadonlySet<number>;
}

export interface Look {
  readonly seen: boolean;
  readonly shown: number;
  readonly done: boolean;
  readonly running: boolean;
  readonly come: number;
  readonly keep: number;
}

export function lookAt(shot: Shot, step: number): Look {
  const beat = shot.clock.beats.get(step);
  const seen = beat !== undefined && shot.t >= beat.look;
  if (!beat || !shot.built) return { seen, shown: 0, done: false, running: false, come: 0, keep: 0 };
  const done = shot.t >= beat.land;
  return {
    seen,
    shown: done ? 1 : beat.run ? part([beat.run[0], beat.land], shot.t) : 0,
    done,
    running: beat.run !== null && shot.t >= beat.run[0] && !done,
    come: beat.come ? easeInOut(part(beat.come, shot.t)) : 0,
    keep: beat.keep ? easeInOut(part(beat.keep, shot.t)) : 0,
  };
}

export function toneOf(shot: Shot, layer: Layer, colors: Palette): string {
  if (layer.fate === "shared") {
    const same = shot.scene.layers.get(shot.scene.plan.steps[layer.step]?.same ?? -1);
    return same ? toneOf(shot, same, colors) : colors.cached;
  }
  if (layer.fate === "error") return colors.error;
  return layer.fate === "cached" ? colors.cached : colors.made;
}

export function isMade(shot: Shot, layer: Layer): boolean {
  if (layer.fate === "shared") {
    const same = shot.scene.layers.get(shot.scene.plan.steps[layer.step]?.same ?? -1);
    return same !== undefined && isMade(shot, same);
  }
  return layer.fate === "made";
}

export function dim(shot: Shot, step: number): number {
  return shot.lit && !shot.lit.has(step) ? 0.4 : 1;
}

export interface Piles {
  readonly mb: Point[];
  readonly ticks: Point[];
}

export function pile(marks: readonly Mark[], origin: Point, perRow: number, pitch: number, from = 0, to = marks.length): Piles {
  const mb: Point[] = [];
  const ticks: Point[] = [];
  for (let k = from; k < to; k++) (marks[k]?.kind === "mb" ? mb : ticks).push(dotAt(origin, k, perRow, pitch));
  return { mb, ticks };
}

export function shapeOf(made: boolean): Shape {
  return made ? "square" : "round";
}
