import type { Box, Point } from "./layout.ts";
import { palette, type Palette } from "./palette.ts";

export type Shape = "round" | "square" | "ring" | "tick";

export class Pen {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  colors: Palette;
  width = 0;
  height = 0;
  private readonly cut = new Map<string, string>();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D context");
    this.ctx = ctx;
    this.colors = palette();
  }

  size(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(height * dpr));
    if (w !== this.canvas.width || h !== this.canvas.height) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${height}px`;
    }
    this.width = width;
    this.height = height;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  forget(): void {
    this.cut.clear();
    this.colors = palette();
  }

  clear(): void {
    const { ctx } = this;
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
  }

  sans(size: number, weight = 400): void {
    this.ctx.font = `${weight} ${size}px ${this.colors.sans}`;
  }

  mono(size: number, weight = 400): void {
    this.ctx.font = `${weight} ${size}px ${this.colors.mono}`;
  }

  fit(text: string, room: number): string {
    const { ctx } = this;
    const id = `${ctx.font}|${Math.round(room)}|${text}`;
    const known = this.cut.get(id);
    if (known !== undefined) return known;
    let out = text;
    if (ctx.measureText(text).width > room) {
      let low = 0;
      let high = text.length;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (ctx.measureText(`${text.slice(0, mid).trimEnd()}...`).width <= room) low = mid;
        else high = mid - 1;
      }
      out = low > 0 ? `${text.slice(0, low).trimEnd()}...` : "";
    }
    if (this.cut.size > 600) this.cut.clear();
    this.cut.set(id, out);
    return out;
  }

  write(text: string, x: number, y: number, color: string, room = Infinity, align: CanvasTextAlign = "left"): number {
    const { ctx } = this;
    const shown = room === Infinity ? text : this.fit(text, room);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(shown, x, y);
    return ctx.measureText(shown).width;
  }

  dots(points: readonly Point[], shape: Shape, pitch: number, color: string): void {
    if (points.length === 0) return;
    const { ctx } = this;
    ctx.beginPath();
    if (shape === "square") {
      const a = pitch * 0.56;
      for (const p of points) ctx.rect(p.x - a / 2, p.y - a / 2, a, a);
    } else if (shape === "tick") {
      const h = Math.min(8, pitch * 0.95);
      for (const p of points) ctx.rect(p.x - 0.9, p.y - h / 2, 1.8, h);
    } else {
      const r = shape === "ring" ? pitch * 0.24 : pitch * 0.32;
      for (const p of points) {
        ctx.moveTo(p.x + r, p.y);
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      }
    }
    if (shape === "ring") {
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.lineWidth = 1;
    } else {
      ctx.fillStyle = color;
      ctx.fill();
    }
  }

  frame(b: Box, color: string, dash: readonly number[] | null = null): void {
    const { ctx } = this;
    ctx.strokeStyle = color;
    if (dash) ctx.setLineDash([...dash]);
    const x = Math.round(b.x) + 0.5;
    const y = Math.round(b.y) + 0.5;
    ctx.strokeRect(x, y, Math.round(b.x + b.w) - Math.round(b.x) - 1, Math.round(b.y + b.h) - Math.round(b.y));
    if (dash) ctx.setLineDash([]);
  }

  wire(points: readonly Point[], color: string, progress = 1, dash: readonly number[] | null = null, width = 1): void {
    const first = points[0];
    const last = points[points.length - 1];
    if (!first || !last || progress <= 0) return;
    const { ctx } = this;
    let length = 0;
    for (let i = 1; i < points.length; i++) length += Math.abs(points[i]!.x - points[i - 1]!.x) + Math.abs(points[i]!.y - points[i - 1]!.y);
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < points.length - 1; i++) {
      const a = points[i - 1]!;
      const b = points[i]!;
      const c = points[i + 1]!;
      const r = Math.min(5, (Math.abs(b.x - a.x) + Math.abs(b.y - a.y)) / 2, (Math.abs(c.x - b.x) + Math.abs(c.y - b.y)) / 2);
      ctx.arcTo(b.x, b.y, c.x, c.y, r);
    }
    ctx.lineTo(last.x, last.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (progress < 1) ctx.setLineDash([length * progress, length]);
    else if (dash) ctx.setLineDash([...dash]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
  }

  line(x0: number, y0: number, x1: number, y1: number, color: string, dash: readonly number[] | null = null, width = 1): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (dash) ctx.setLineDash([...dash]);
    ctx.stroke();
    if (dash) ctx.setLineDash([]);
    ctx.lineWidth = 1;
  }

  head(x: number, y: number, dx: number, dy: number, color: string): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - dx * 5 - dy * 3, y - dy * 5 - dx * 3);
    ctx.lineTo(x - dx * 5 + dy * 3, y - dy * 5 + dx * 3);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
}
