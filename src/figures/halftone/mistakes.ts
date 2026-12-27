import {
  clamp01,
  dotSize,
  fullSize,
  drawHalftone,
  lattice,
  toLinear,
  touchCoverage,
  traceDot,
  type Dot,
  type Grid,
  type Shape,
} from "./halftone.ts";

export type Mistake = "linear-radius" | "linear-blend" | "unrotated" | "no-diagonal" | "no-moveto" | "gamma";

export type SizeRule = (coverage: number, cell: number, shape: Shape) => number;
type Trace = (path: CanvasPath, grid: Grid, dot: Dot, size: number) => void;

export const linearSize: SizeRule = (coverage, cell) => (cell / 2) * clamp01(coverage);

export const blendedSize: SizeRule = (coverage, cell, shape) => {
  const c = clamp01(coverage);
  const touch = touchCoverage(shape);
  if (c <= touch) return dotSize(c, cell, shape);
  return cell * (0.5 + ((fullSize(shape) - 0.5) * (c - touch)) / (1 - touch));
};

export function* latticeToEdges({ width, height, cell, angle }: Grid): Generator<Dot> {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let row = cell / 2; row < height; row += cell) {
    for (let col = cell / 2; col < width; col += cell) {
      const u = col - width / 2;
      const v = row - height / 2;
      yield { x: width / 2 + u * cos - v * sin, y: height / 2 + u * sin + v * cos, i: u / cell, j: v / cell };
    }
  }
}

export const insideEdgeGrid = ({ width, height, cell }: Grid, { i, j }: Dot): boolean =>
  Math.abs(i * cell) <= width / 2 && Math.abs(j * cell) <= height / 2;

const traceUnrotated: Trace = (path, grid, dot, size) => traceDot(path, { ...grid, angle: 0 }, dot, size);

const traceJoined: Trace = (path, { shape, angle }, { x, y }, size) => {
  if (shape === "circle") {
    path.arc(x, y, size, 0, 2 * Math.PI);
    return;
  }
  const corner = shape === "square" ? size * Math.SQRT2 : size;
  const start = shape === "square" ? angle + Math.PI / 4 : angle;
  for (let k = 0; k < 4; k++) {
    const a = start + (k * Math.PI) / 2;
    path.lineTo(x + corner * Math.cos(a), y + corner * Math.sin(a));
  }
  path.closePath();
};

export function lightOfBytes(pixels: Uint8ClampedArray, k: number): number {
  const [r = 0, g = 0, b = 0, a = 0] = pixels.subarray(4 * k, 4 * k + 4);
  return ((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255) * (a / 255);
}

export const coverageForTone = (tone: number, mistake: Mistake | null): number =>
  mistake === "gamma" ? tone : toLinear(tone);

export function sizeRule(mistake: Mistake | null): SizeRule {
  if (mistake === "linear-radius") return linearSize;
  if (mistake === "linear-blend") return blendedSize;
  return dotSize;
}

export function traceWith(
  path: CanvasPath,
  grid: Grid,
  coverageAt: (x: number, y: number) => number,
  mistake: Mistake | null,
  limit = Infinity,
): void {
  const size = sizeRule(mistake);
  const points = mistake === "no-diagonal" ? latticeToEdges : lattice;
  const trace = mistake === "no-moveto" ? traceJoined : mistake === "unrotated" ? traceUnrotated : traceDot;
  let count = 0;
  for (const dot of points(grid)) {
    if (count >= limit) return;
    count += 1;
    const s = size(coverageAt(dot.x, dot.y), grid.cell, grid.shape);
    if (s > 0) trace(path, grid, dot, s);
  }
}

export function drawWith(
  ctx: CanvasRenderingContext2D,
  grid: Grid,
  coverageAt: (x: number, y: number) => number,
  mistake: Mistake | null,
  limit = Infinity,
): void {
  if (mistake === null || mistake === "gamma") return drawHalftone(ctx, grid, coverageAt);
  ctx.beginPath();
  traceWith(ctx, grid, coverageAt, mistake, limit);
  ctx.fill();
}
