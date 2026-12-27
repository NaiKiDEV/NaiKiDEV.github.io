import type { Shape } from "./halftone.ts";
import { cornersOf, traceCorners, type Corners } from "./outline.ts";
import { ACCENT, ERROR, INK, LINE_STRONG, PAPER, SHADE, cased, hatch, outlineRect, type Rect } from "./paint.ts";

const SAME = 0.015;
const ROUND = 0.5;
const SIZE_FONT = '500 13px "IBM Plex Mono", monospace';

export interface Look {
  readonly rect: Rect;
  readonly field: Rect;
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
  readonly cell: number;
  readonly size: number;
  readonly right: number;
  readonly outline: number;
  readonly angle: number;
  readonly turn: number;
  readonly shape: Shape;
  readonly focus: string | null;
  readonly joins: ((ctx: CanvasRenderingContext2D) => void) | null;
}

export function fieldAround(x: number, y: number, rect: Rect, zoom: number, within: { width: number; height: number }): Rect {
  const width = Math.min(rect.width / zoom, within.width);
  const height = Math.min(rect.height / zoom, within.height);
  const clamp = (at: number, size: number, limit: number) => Math.min(Math.max(at - size / 2, 0), limit - size);
  return { x: clamp(x, width, within.width), y: clamp(y, height, within.height), width, height };
}

function outlineAt(corners: Corners, x: number, y: number, size: number): Path2D {
  const path = new Path2D();
  if (size > 0) traceCorners(path, corners, x, y, size);
  return path;
}

const smooth = (outline: number, turn: number): Corners => cornersOf(outline === ROUND ? ROUND + 1e-6 : outline, turn);

function drawSize(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, length: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(0, -3);
  ctx.lineTo(0, 3);
  ctx.moveTo(0, 0);
  ctx.lineTo(length - 1, 0);
  ctx.moveTo(length - 5, -3);
  ctx.lineTo(length - 1, 0);
  ctx.lineTo(length - 5, 3);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = PAPER;
  ctx.font = SIZE_FONT;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("s", x + (Math.cos(angle) * length) / 2 + Math.sin(angle) * 9, y + (Math.sin(angle) * length) / 2 - Math.cos(angle) * 9);
}

export function drawLoupe(ctx: CanvasRenderingContext2D, ink: HTMLCanvasElement, ratio: number, look: Look): void {
  const { rect, field, zoom, angle, outline, focus, joins } = look;
  const size = look.size * zoom;
  const right = look.right * zoom;
  const half = (look.cell / 2) * zoom;
  const x = rect.x + (look.x - field.x) * zoom;
  const y = rect.y + (look.y - field.y) * zoom;

  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.width, rect.height);
  ctx.clip();
  ctx.fillStyle = PAPER;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    ink,
    field.x * ratio,
    field.y * ratio,
    field.width * ratio,
    field.height * ratio,
    rect.x,
    rect.y,
    field.width * zoom,
    field.height * zoom,
  );

  const cell = outlineAt(cornersOf(0, angle), x, y, half);
  const drawn = outlineAt(smooth(outline, angle * look.turn), x, y, size);
  const wanted = outlineAt(smooth(outline, angle), x, y, right);
  const differs = !joins && (Math.abs(size - right) > right * SAME || (look.turn < 1 && outline !== ROUND));
  const around = new Path2D();
  around.rect(rect.x, rect.y, rect.width, rect.height);
  around.addPath(cell);
  ctx.fillStyle = SHADE;
  ctx.fill(around, "evenodd");

  if (differs) {
    const gap = new Path2D(wanted);
    gap.addPath(drawn);
    ctx.save();
    ctx.clip(cell);
    ctx.fillStyle = hatch(ctx, ERROR);
    ctx.fill(gap, "evenodd");
    ctx.restore();
  } else if (!joins && size > half * 1.01 && look.shape !== "square") {
    ctx.save();
    ctx.clip(around, "evenodd");
    ctx.fillStyle = hatch(ctx, ACCENT, focus === "overlap" ? 3 : 5);
    ctx.fill(drawn);
    ctx.restore();
  }

  if (joins) {
    ctx.save();
    ctx.translate(rect.x - field.x * zoom, rect.y - field.y * zoom);
    ctx.scale(zoom, zoom);
    joins(ctx);
    ctx.strokeStyle = ERROR;
    ctx.lineWidth = 1.25 / zoom;
    ctx.stroke();
    ctx.restore();
  }

  cased(ctx, cell, INK, 1);
  if (differs) cased(ctx, wanted, INK, 1.25, [4, 3]);
  if (!joins && size > 0) cased(ctx, drawn, ACCENT, focus === "sqrt" || focus === "overlap" ? 2.5 : 1.5);
  if (focus === "knee") cased(ctx, outlineAt(smooth(outline, angle), x, y, half), ACCENT, 2, [2, 3]);
  if (!joins && size > 18) drawSize(ctx, x, y, angle * look.turn, size);
  ctx.restore();
  outlineRect(ctx, rect, LINE_STRONG);
}
