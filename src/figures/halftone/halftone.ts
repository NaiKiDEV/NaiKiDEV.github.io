const AREA = { circle: Math.PI, diamond: 2, square: 4 };
const FULL = { circle: Math.SQRT1_2, diamond: 1, square: 0.5 };

export type Shape = keyof typeof AREA;

export interface Grid {
  width: number;
  height: number;
  cell: number;
  angle: number;
  shape: Shape;
}

export interface Dot {
  x: number;
  y: number;
  i: number;
  j: number;
}

export interface Cells {
  cols: number;
  rows: number;
  pixels: Uint8ClampedArray;
}

export const clamp01 = (value: number): number => Math.min(Math.max(value, 0), 1);

export const touchCoverage = (shape: Shape): number => AREA[shape] / 4;

export const fullSize = (shape: Shape): number => FULL[shape];

export function inkInCell(size: number, shape: Shape): number {
  const spill = Math.max(size - 0.5, 0);
  if (shape === "square") return Math.min(2 * size, 1) ** 2;
  if (shape === "diamond") return 2 * size ** 2 - 4 * spill ** 2;
  if (spill === 0) return Math.PI * size ** 2;
  const theta = Math.acos(0.5 / size);
  const cap = size ** 2 * theta - 0.5 * Math.sqrt(size ** 2 - 0.25);
  return Math.PI * size ** 2 - 4 * cap;
}

export function dotSize(coverage: number, cell: number, shape: Shape): number {
  const c = clamp01(coverage);
  const touch = AREA[shape] / 4;
  if (c <= touch) return cell * Math.sqrt(c / AREA[shape]);
  let low = 0.5;
  let high = FULL[shape];
  for (let step = 0; step < 24; step++) {
    const mid = (low + high) / 2;
    if (inkInCell(mid, shape) < c) low = mid;
    else high = mid;
  }
  return cell * high;
}

export function hash(i: number, j: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 2 ** 32 - 0.5;
}

export function* lattice(grid: Grid, jitter = 0): Generator<Dot> {
  const { width, height, cell, angle } = grid;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const reach = Math.hypot(width, height) / 2 + cell;
  const n = Math.ceil(reach / cell);
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const u = (i + jitter * hash(i, j)) * cell;
      const v = (j + jitter * hash(j, i)) * cell;
      const x = width / 2 + u * cos - v * sin;
      const y = height / 2 + u * sin + v * cos;
      if (x < -cell || x > width + cell) continue;
      if (y < -cell || y > height + cell) continue;
      yield { x, y, i, j };
    }
  }
}

export function traceDot(
  path: CanvasPath,
  { shape, angle }: Grid,
  { x, y }: Dot,
  size: number,
): void {
  if (shape === "circle") {
    path.moveTo(x + size, y);
    path.arc(x, y, size, 0, 2 * Math.PI);
    return;
  }
  const corner = shape === "square" ? size * Math.SQRT2 : size;
  const start = shape === "square" ? angle + Math.PI / 4 : angle;
  for (let k = 0; k < 4; k++) {
    const a = start + (k * Math.PI) / 2;
    const px = x + corner * Math.cos(a);
    const py = y + corner * Math.sin(a);
    if (k === 0) path.moveTo(px, py);
    else path.lineTo(px, py);
  }
  path.closePath();
}

export function drawHalftone(
  ctx: CanvasRenderingContext2D,
  grid: Grid,
  coverageAt: (x: number, y: number) => number,
): void {
  ctx.beginPath();
  for (const dot of lattice(grid)) {
    const size = dotSize(coverageAt(dot.x, dot.y), grid.cell, grid.shape);
    if (size > 0) traceDot(ctx, grid, dot, size);
  }
  ctx.fill();
}

export function measureInk(ctx: CanvasRenderingContext2D): number {
  const { width, height } = ctx.canvas;
  const { data } = ctx.getImageData(0, 0, width, height);
  let ink = 0;
  for (let k = 3; k < data.length; k += 4) ink += data[k] ?? 0;
  return ink / 255 / (width * height);
}

export function toLinear(value: number): number {
  if (value <= 0.04045) return value / 12.92;
  return ((value + 0.055) / 1.055) ** 2.4;
}

export function toEncoded(value: number): number {
  if (value <= 0.0031308) return value * 12.92;
  return 1.055 * value ** (1 / 2.4) - 0.055;
}

export function lightOf(pixels: Uint8ClampedArray, k: number): number {
  const [r = 0, g = 0, b = 0, a = 0] = pixels.subarray(4 * k, 4 * k + 4);
  const light =
    0.2126 * toLinear(r / 255) +
    0.7152 * toLinear(g / 255) +
    0.0722 * toLinear(b / 255);
  return light * (a / 255);
}

export function sampleCells(source: CanvasImageSource, grid: Grid): Cells {
  const cols = Math.ceil(grid.width / grid.cell);
  const rows = Math.ceil(grid.height / grid.cell);
  const ctx = new OffscreenCanvas(cols, rows).getContext("2d", {
    willReadFrequently: true,
  });
  if (!ctx) throw new Error("2D canvas is not available");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, cols, rows);
  return { cols, rows, pixels: ctx.getImageData(0, 0, cols, rows).data };
}

export function cellAt(cells: Cells, grid: Grid, x: number, y: number): number {
  const col = Math.floor((x / grid.width) * cells.cols);
  const row = Math.floor((y / grid.height) * cells.rows);
  const c = Math.min(Math.max(col, 0), cells.cols - 1);
  const r = Math.min(Math.max(row, 0), cells.rows - 1);
  return r * cells.cols + c;
}
