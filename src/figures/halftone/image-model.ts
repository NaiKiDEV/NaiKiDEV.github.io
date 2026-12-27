import { cellAt, lattice, lightOf, sampleCells, toLinear, type Cells, type Dot, type Grid } from "./halftone.ts";
import { lightOfBytes, sizeRule, type Mistake } from "./mistakes.ts";

const ANGLE = Math.PI / 4;

const WEIGHTS = [0.2126, 0.7152, 0.0722] as const;
const LINEAR = Float64Array.from({ length: 256 }, (_, byte) => toLinear(byte / 255));

export function meanLight(ctx: CanvasRenderingContext2D): number {
  const { width, height } = ctx.canvas;
  const pixels = ctx.getImageData(0, 0, width, height).data;
  let sum = 0;
  for (let k = 0; k < pixels.length; k += 4) {
    const light =
      WEIGHTS[0] * (LINEAR[pixels[k] ?? 0] ?? 0) + WEIGHTS[1] * (LINEAR[pixels[k + 1] ?? 0] ?? 0) + WEIGHTS[2] * (LINEAR[pixels[k + 2] ?? 0] ?? 0);
    sum += (light * (pixels[k + 3] ?? 0)) / 255;
  }
  return sum / (width * height);
}

export interface Screen {
  readonly grid: Grid;
  readonly cells: Cells;
  readonly mistake: Mistake | null;
}

export function screenOf(source: HTMLCanvasElement, width: number, height: number, cell: number, mistake: Mistake | null): Screen {
  const grid: Grid = { width, height, cell, angle: ANGLE, shape: "circle" };
  return { grid, cells: sampleCells(source, grid), mistake };
}

export function coverageAt({ grid, cells, mistake }: Screen, x: number, y: number): number {
  const light = mistake === "gamma" ? lightOfBytes : lightOf;
  return light(cells.pixels, cellAt(cells, grid, x, y));
}

const sizeAt = (screen: Screen, x: number, y: number): number =>
  sizeRule(screen.mistake)(coverageAt(screen, x, y), screen.grid.cell, "circle");

export function nearestDot({ width, height, cell, angle }: Grid, x: number, y: number): Dot {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = x - width / 2;
  const dy = y - height / 2;
  const place = (i: number, j: number): Dot => ({
    x: width / 2 + (i * cos - j * sin) * cell,
    y: height / 2 + (i * sin + j * cos) * cell,
    i,
    j,
  });
  const i = Math.round((dx * cos + dy * sin) / cell);
  const j = Math.round((dy * cos - dx * sin) / cell);
  const near = place(i, j);
  const inside = (dot: Dot) => dot.x >= 0 && dot.x < width && dot.y >= 0 && dot.y < height;
  if (inside(near)) return near;
  let best = near;
  let gap = Infinity;
  for (let di = -1; di <= 1; di++) {
    for (let dj = -1; dj <= 1; dj++) {
      const dot = place(i + di, j + dj);
      const distance = Math.hypot(dot.x - x, dot.y - y);
      if (!inside(dot) || distance >= gap) continue;
      best = dot;
      gap = distance;
    }
  }
  return best;
}

export interface Reading {
  readonly dot: Dot;
  readonly patch: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly channels: readonly [red: number, green: number, blue: number];
  readonly right: number;
  readonly coverage: number;
}

export function readingAt(screen: Screen, x: number, y: number): Reading {
  const { grid, cells } = screen;
  const dot = nearestDot(grid, x, y);
  const k = cellAt(cells, grid, dot.x, dot.y);
  const width = grid.width / cells.cols;
  const height = grid.height / cells.rows;
  const channel = (at: number) => cells.pixels[4 * k + at] ?? 0;
  return {
    dot,
    patch: { x: (k % cells.cols) * width, y: Math.floor(k / cells.cols) * height, width, height },
    channels: [channel(0), channel(1), channel(2)],
    right: lightOf(cells.pixels, k),
    coverage: coverageAt(screen, dot.x, dot.y),
  };
}

export type Sizes = ReadonlyMap<number, number>;

const ROW = 4096;

const keyOf = ({ i, j }: Dot): number => (i + ROW / 2) * ROW + j + ROW / 2;

export function mixedSizes(from: Sizes, screen: Screen, t: number): Sizes {
  const sizes = new Map<number, number>();
  for (const dot of lattice(screen.grid)) {
    const before = from.get(keyOf(dot)) ?? 0;
    sizes.set(keyOf(dot), before + (sizeAt(screen, dot.x, dot.y) - before) * t);
  }
  return sizes;
}

export function sizesOf(screen: Screen): Sizes {
  return mixedSizes(new Map(), screen, 1);
}

export function forEachDot(screen: Screen, sizes: Sizes, visit: (dot: Dot, size: number) => void): void {
  for (const dot of lattice(screen.grid)) visit(dot, sizes.get(keyOf(dot)) ?? 0);
}
