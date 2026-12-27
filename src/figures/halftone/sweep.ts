import { measureInk, toEncoded, type Grid, type Shape } from "./halftone.ts";
import { coverageForTone, drawWith, type Mistake } from "./mistakes.ts";
import type { Point } from "./plot-draw.ts";
import { CELL } from "./tone.ts";
import type { Stop } from "./tween.ts";

const POINTS = 41;
const SIDE = 120;
const SCALE = 3;
const SLICE_MS = 4;

let shared: CanvasRenderingContext2D | null = null;

function surface(): CanvasRenderingContext2D | null {
  if (shared) return shared;
  const canvas = document.createElement("canvas");
  canvas.width = SIDE * SCALE;
  canvas.height = SIDE * SCALE;
  shared = canvas.getContext("2d", { willReadFrequently: true });
  shared?.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  return shared;
}

function measure(k: number, grid: Grid, mistake: Mistake | null): Point {
  const asked = k / (POINTS - 1);
  const ctx = surface();
  if (!ctx) return [asked, asked];
  const coverage = coverageForTone(toEncoded(asked), mistake);
  ctx.clearRect(0, 0, SIDE, SIDE);
  drawWith(ctx, grid, () => coverage, mistake);
  return [asked, measureInk(ctx)];
}

export function sweep(shape: Shape, angle: number, mistake: Mistake | null, before: readonly Point[], show: (curve: readonly Point[]) => void): Stop {
  const grid: Grid = { width: SIDE, height: SIDE, cell: CELL, angle, shape };
  const done: Point[] = [];
  let frame = 0;
  const slice = () => {
    const start = performance.now();
    while (done.length < POINTS && performance.now() - start < SLICE_MS) done.push(measure(done.length, grid, mistake));
    frame = done.length < POINTS ? requestAnimationFrame(slice) : 0;
    show([...done, ...before.slice(done.length)]);
  };
  frame = requestAnimationFrame(slice);
  return () => cancelAnimationFrame(frame);
}
