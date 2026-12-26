import { palette, type Palette } from "./palette.ts";

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export type Focus = ReadonlySet<string>;

export function lit(focus: Focus, ...ids: readonly string[]): number {
  return focus.size === 0 || ids.some((id) => focus.has(id)) ? 1 : 0.22;
}

export class Sheet {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  colors: Palette;
  width = 0;
  height = 0;
  dpr = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D context");
    this.ctx = ctx;
    this.colors = palette();
  }

  resize(width: number, height: number): boolean {
    this.colors = palette();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(height * dpr));
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    const changed = w !== this.canvas.width || h !== this.canvas.height;
    if (changed) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return changed;
  }

  clear(): void {
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  text(value: string, x: number, y: number, tone: string, align: CanvasTextAlign = "left", kind: "sans" | "mono" | "strong" = "sans"): number {
    const { ctx, colors } = this;
    ctx.font = kind === "mono" ? `11px ${colors.mono}` : `${kind === "strong" ? "500 " : ""}11.5px ${colors.sans}`;
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = tone;
    ctx.fillText(value, x, y);
    return ctx.measureText(value).width;
  }

  dot(x: number, y: number, r: number): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ring(x: number, y: number, r: number): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
}
