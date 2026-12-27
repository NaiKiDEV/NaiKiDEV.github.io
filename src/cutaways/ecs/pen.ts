import type { Command } from "./commands.ts";
import type { ComponentType } from "./component.ts";
import { Palette, type Ink } from "./palette.ts";
import { C } from "./scene.ts";

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export type Face = "sans" | "strong" | "mono" | "monoStrong";

const FACES: Record<Face, string> = {
  sans: `11.5px "IBM Plex Sans Variable", "Segoe UI", system-ui, sans-serif`,
  strong: `600 12px "IBM Plex Sans Variable", "Segoe UI", system-ui, sans-serif`,
  mono: `11px "IBM Plex Mono", ui-monospace, monospace`,
  monoStrong: `500 12px "IBM Plex Mono", ui-monospace, monospace`,
};

export type Glyph = "unit" | "burning" | "hot" | "cooled" | "emitter";

export function glyphOf(has: (type: ComponentType) => boolean): Glyph {
  if (has(C.Burning)) return "burning";
  if (has(C.Health)) return "unit";
  if (has(C.Hot)) return "hot";
  if (has(C.Emitter)) return "emitter";
  return "cooled";
}

export const GLYPH_NAMES: Record<Glyph, string> = { unit: "Unit", burning: "Burning unit", hot: "Hot spark", cooled: "Cooled spark", emitter: "Emitter" };

export class Pen {
  readonly ctx: CanvasRenderingContext2D;
  inks: Palette;
  private face: Face | null = null;
  private outer: Face | null = null;
  private dpr = 1;

  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
    this.inks = new Palette();
  }

  begin(width: number, height: number, dpr: number): void {
    const { ctx } = this;
    this.dpr = dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    this.face = null;
  }

  text(s: string, x: number, y: number, ink: Ink = "text", alpha = 1, face: Face = "sans", align: CanvasTextAlign = "left"): void {
    const { ctx } = this;
    this.use(face);
    ctx.fillStyle = this.inks.of(ink, alpha);
    if (ctx.textAlign !== align) ctx.textAlign = align;
    ctx.fillText(s, x, y);
  }

  clip(x: number, y: number, w: number, h: number): void {
    const { ctx } = this;
    this.outer = this.face;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }

  unclip(): void {
    this.ctx.restore();
    this.face = this.outer;
  }

  private use(face: Face): void {
    if (this.face === face) return;
    this.face = face;
    this.ctx.font = FACES[face];
  }

  measure(s: string, face: Face = "sans"): number {
    this.use(face);
    return this.ctx.measureText(s).width;
  }

  slanted(s: string, x: number, y: number, ink: Ink = "text", alpha = 1, face: Face = "sans"): void {
    const { ctx } = this;
    ctx.translate(x, y);
    ctx.rotate(-Math.PI / 4);
    this.text(s, 0, 0, ink, alpha, face);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  line(x0: number, y0: number, x1: number, y1: number, ink: Ink, alpha = 1, width = 1, dash: readonly number[] | null = null): void {
    const { ctx } = this;
    ctx.strokeStyle = this.inks.of(ink, alpha);
    ctx.lineWidth = width;
    if (dash) ctx.setLineDash(dash as number[]);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    if (dash) ctx.setLineDash([]);
  }

  fill(x: number, y: number, w: number, h: number, ink: Ink, alpha = 1): void {
    this.ctx.fillStyle = this.inks.of(ink, alpha);
    this.ctx.fillRect(x, y, w, h);
  }

  box(x: number, y: number, w: number, h: number, ink: Ink, alpha = 1, width = 1, dash: readonly number[] | null = null): void {
    const { ctx } = this;
    ctx.strokeStyle = this.inks.of(ink, alpha);
    ctx.lineWidth = width;
    if (dash) ctx.setLineDash(dash as number[]);
    const o = width / 2;
    ctx.strokeRect(x + o, y + o, w - width, h - width);
    if (dash) ctx.setLineDash([]);
  }

  ring(x: number, y: number, r: number, ink: Ink, alpha = 1, width = 1.2, dash: readonly number[] | null = null): void {
    const { ctx } = this;
    ctx.strokeStyle = this.inks.of(ink, alpha);
    ctx.lineWidth = width;
    if (dash) ctx.setLineDash(dash as number[]);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    if (dash) ctx.setLineDash([]);
  }

  dot(x: number, y: number, r: number, ink: Ink, alpha = 1): void {
    const { ctx } = this;
    ctx.fillStyle = this.inks.of(ink, alpha);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  cross(x: number, y: number, r: number, ink: Ink, alpha = 1, width = 1.5): void {
    const { ctx } = this;
    ctx.strokeStyle = this.inks.of(ink, alpha);
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x - r, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.moveTo(x + r, y - r);
    ctx.lineTo(x - r, y + r);
    ctx.stroke();
  }

  glyph(kind: Glyph, x: number, y: number, r: number, alpha = 1): void {
    if (kind === "hot") this.dot(x, y, r * 0.5, "fire", alpha);
    else if (kind === "cooled") this.ring(x, y, r * 0.42, "muted", alpha, 1);
    else if (kind === "emitter") this.box(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6, "sand", alpha, 1.2);
    else if (kind === "unit") this.ring(x, y, r * 0.8, "text", alpha, 1.1);
    else {
      this.dot(x, y, r * 0.8, "fire", alpha * 0.35);
      this.ring(x, y, r * 0.8, "fire", alpha, 1.5);
    }
  }

  mark(kind: "read" | "write" | "need" | "none", x: number, y: number, alpha = 1): void {
    if (kind === "read") this.ring(x, y, 3.6, "read", alpha, 1.7);
    else if (kind === "write") this.fill(x - 4, y - 4, 8, 8, "write", alpha);
    else if (kind === "need") this.dot(x, y, 2.2, "text", alpha);
    else this.cross(x, y, 3.6, "text", alpha, 1.4);
  }

  command(kind: Command["kind"], x: number, y: number, ink: Ink = "text", alpha = 1): void {
    const { ctx } = this;
    if (kind === "despawn") {
      this.cross(x, y, 4, ink, alpha, 1.5);
      return;
    }
    if (kind === "add") {
      this.fill(x - 4, y - 4, 8, 8, ink, alpha);
      return;
    }
    if (kind === "remove") {
      this.box(x - 4.5, y - 4.5, 9, 9, ink, alpha, 1.4);
      return;
    }
    ctx.strokeStyle = this.inks.of(ink, alpha);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x - 4.5, y);
    ctx.lineTo(x + 4.5, y);
    ctx.moveTo(x, y - 4.5);
    ctx.lineTo(x, y + 4.5);
    ctx.stroke();
  }
}

export function clamp(v: number, low = 0, high = 1): number {
  return Math.min(high, Math.max(low, v));
}

export function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

export function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}

export function inside(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

export function num(n: number): string {
  const v = Math.abs(n) < 0.05 ? 0 : n;
  return Math.abs(v) >= 9.95 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1);
}
