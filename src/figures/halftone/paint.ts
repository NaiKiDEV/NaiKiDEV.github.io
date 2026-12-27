export const INK = "#ece8df";
export const PAPER = "#121416";
export const ACCENT = "#ffb23e";
export const ERROR = "#f28b82";
export const LINE = "#2a2e33";
export const LINE_STRONG = "#464c53";
export const MUTED = "#9da1a6";
export const SHADE = "rgb(18 20 22 / 0.55)";
const CASING = "rgb(18 20 22 / 0.7)";

const MAX_RATIO = 2;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const pixelRatio = (): number => Math.min(window.devicePixelRatio || 1, MAX_RATIO);

export function fitCanvas(canvas: HTMLCanvasElement, width: number, height: number, read = false): CanvasRenderingContext2D {
  const ratio = pixelRatio();
  const w = Math.max(Math.round(width * ratio), 1);
  const h = Math.max(Math.round(height * ratio), 1);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext("2d", read ? { willReadFrequently: true } : undefined);
  if (!ctx) throw new Error("2D canvas is not available");
  ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

const patterns = new Map<string, HTMLCanvasElement>();

function hatchTile(color: string, step: number): HTMLCanvasElement {
  const key = `${color}|${step}`;
  const known = patterns.get(key);
  if (known) return known;
  const tile = document.createElement("canvas");
  tile.width = step * 2;
  tile.height = step * 2;
  const ctx = tile.getContext("2d");
  if (ctx) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const at of [-step * 2, 0, step * 2]) {
      ctx.moveTo(at - 2, step * 2 + 2);
      ctx.lineTo(at + step * 2 + 2, -2);
    }
    ctx.stroke();
  }
  patterns.set(key, tile);
  return tile;
}

export function hatch(ctx: CanvasRenderingContext2D, color: string, step = 5): CanvasPattern | string {
  const pattern = ctx.createPattern(hatchTile(color, step), "repeat");
  pattern?.setTransform(new DOMMatrix().scale(0.5));
  return pattern ?? color;
}

export function cased(ctx: CanvasRenderingContext2D, path: Path2D, color: string, width: number, dash: readonly number[] = []): void {
  ctx.save();
  ctx.strokeStyle = CASING;
  ctx.lineWidth = width + 2;
  ctx.stroke(path);
  ctx.setLineDash([...dash]);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke(path);
  ctx.restore();
}

export function outlineRect(ctx: CanvasRenderingContext2D, { x, y, width, height }: Rect, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
}
