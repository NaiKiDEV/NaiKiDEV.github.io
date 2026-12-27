import type { Light, Target } from "./links.ts";
import type { Palette } from "./palette.ts";

export const HEAD = 24;
export const NARROW = 480;

export interface Frame {
  readonly ctx: CanvasRenderingContext2D;
  readonly colors: Palette;
  readonly width: number;
  readonly height: number;
  readonly cw: number;
  readonly scroll: number;
  readonly now: number;
  readonly light: Light | null;
  readonly dims: boolean;
}

export interface Stop {
  readonly target: Target;
  readonly y: number;
  readonly text: string;
}

export function clamp(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

export function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}

export function part(now: number, start: number, length: number): number {
  return length <= 0 ? (now >= start ? 1 : 0) : clamp((now - start) / length);
}

export function mono(colors: Palette, weight = 400): string {
  return `${weight} 11px ${colors.mono}`;
}

export function sans(colors: Palette, weight = 400): string {
  return `${weight} 11.5px ${colors.sans}`;
}

export function cut(text: string, width: number, cw: number): string {
  const room = Math.floor(width / cw);
  if (text.length <= room) return text;
  return room > 4 ? `${text.slice(0, room - 3)}...` : text.slice(0, Math.max(0, room));
}

export function line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

export function hatch(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, gap = 5): void {
  if (w <= 0 || h <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.beginPath();
  for (let k = -h; k < w; k += gap) {
    ctx.moveTo(x + k, y + h);
    ctx.lineTo(x + k + h, y);
  }
  ctx.stroke();
  ctx.restore();
}

export function cross(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x - r, y - r);
  ctx.lineTo(x + r, y + r);
  ctx.moveTo(x + r, y - r);
  ctx.lineTo(x - r, y + r);
  ctx.stroke();
}

export function arrow(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - 5, y - 3);
  ctx.lineTo(x - 5, y + 3);
  ctx.closePath();
  ctx.fill();
}

export function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}
