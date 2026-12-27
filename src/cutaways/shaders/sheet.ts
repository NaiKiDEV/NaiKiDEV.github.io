import { hex, rgba, type Tone } from "./palette.ts";

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface TextStyle {
  readonly size?: number;
  readonly tone?: Tone;
  readonly alpha?: number;
  readonly align?: CanvasTextAlign;
  readonly base?: CanvasTextBaseline;
  readonly mono?: boolean;
  readonly back?: boolean;
}

export interface LineStyle {
  readonly tone?: Tone;
  readonly alpha?: number;
  readonly width?: number;
  readonly dash?: readonly number[];
}

let fonts: { sans: string; mono: string } | null = null;

function families(): { sans: string; mono: string } {
  if (!fonts) {
    const s = getComputedStyle(document.documentElement);
    fonts = { sans: s.getPropertyValue("--sans").trim() || "sans-serif", mono: s.getPropertyValue("--mono").trim() || "monospace" };
  }
  return fonts;
}

export class Sheet {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  width = 0;
  height = 0;
  dpr = 1;
  private set = "";

  constructor(cls: string) {
    this.canvas = document.createElement("canvas");
    this.canvas.className = cls;
    this.canvas.setAttribute("aria-hidden", "true");
    this.ctx = this.canvas.getContext("2d")!;
  }

  resize(width: number, height: number, dpr: number): boolean {
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(height * dpr));
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    if (this.canvas.width === w && this.canvas.height === h) return false;
    this.canvas.width = w;
    this.canvas.height = h;
    this.set = "";
    return true;
  }

  clear(): void {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.ctx.globalAlpha = 1;
    this.ctx.setLineDash([]);
  }

  crisp(v: number): number {
    return (Math.round(v * this.dpr - 0.5) + 0.5) / this.dpr;
  }

  font(size = 11, mono = false): void {
    const next = `${size}px ${mono ? families().mono : families().sans}`;
    if (next === this.set) return;
    this.set = next;
    this.ctx.font = next;
  }

  clip(b: Box, draw: () => void): void {
    const c = this.ctx;
    c.save();
    c.beginPath();
    c.rect(b.x, b.y, b.w, b.h);
    c.clip();
    draw();
    c.restore();
    this.set = "";
  }

  measure(text: string, size = 11, mono = false): number {
    this.font(size, mono);
    return this.ctx.measureText(text).width;
  }

  text(text: string, x: number, y: number, s: TextStyle = {}): void {
    const c = this.ctx;
    const size = s.size ?? 11;
    this.font(size, s.mono);
    c.textAlign = s.align ?? "left";
    c.textBaseline = s.base ?? "alphabetic";
    if (s.back) {
      c.lineJoin = "round";
      c.lineWidth = 4;
      c.strokeStyle = rgba("bg", 0.86);
      c.strokeText(text, x, y);
    }
    c.fillStyle = rgba(s.tone ?? "text", s.alpha ?? 1);
    c.fillText(text, x, y);
  }

  private pen(s: LineStyle): void {
    const c = this.ctx;
    c.strokeStyle = rgba(s.tone ?? "line-strong", s.alpha ?? 1);
    c.lineWidth = s.width ?? 1;
    c.setLineDash((s.dash ?? []) as number[]);
  }

  line(points: readonly (readonly [number, number])[], s: LineStyle = {}, closed = false): void {
    if (points.length < 2) return;
    const c = this.ctx;
    this.pen(s);
    c.lineJoin = "round";
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    if (closed) c.closePath();
    c.stroke();
    c.setLineDash([]);
  }

  fill(points: readonly (readonly [number, number])[], tone: Tone, alpha = 1): void {
    const c = this.ctx;
    c.fillStyle = rgba(tone, alpha);
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.fill();
  }

  frame(b: Box, s: LineStyle = {}): void {
    this.pen(s);
    const x = this.crisp(b.x);
    const y = this.crisp(b.y);
    const right = Math.min(this.width - 0.5 / this.dpr, this.crisp(b.x + b.w));
    const bottom = Math.min(this.height - 0.5 / this.dpr, this.crisp(b.y + b.h));
    this.ctx.strokeRect(x, y, right - x, bottom - y);
    this.ctx.setLineDash([]);
  }

  block(b: Box, tone: Tone, alpha = 1): void {
    this.ctx.fillStyle = rgba(tone, alpha);
    this.ctx.fillRect(b.x, b.y, b.w, b.h);
  }

  dot(x: number, y: number, r: number, tone: Tone, alpha = 1): void {
    const c = this.ctx;
    c.fillStyle = rgba(tone, alpha);
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }

  ring(x: number, y: number, r: number, s: LineStyle = {}): void {
    this.pen(s);
    this.ctx.beginPath();
    this.ctx.arc(x, y, r, 0, Math.PI * 2);
    this.ctx.stroke();
    this.ctx.setLineDash([]);
  }

  cross(x: number, y: number, r: number, s: LineStyle = {}): void {
    this.pen(s);
    const c = this.ctx;
    c.beginPath();
    c.moveTo(x - r, y - r);
    c.lineTo(x + r, y + r);
    c.moveTo(x + r, y - r);
    c.lineTo(x - r, y + r);
    c.stroke();
  }

  head(x: number, y: number, angle: number, size: number, tone: Tone, alpha = 1): void {
    const c = this.ctx;
    c.fillStyle = rgba(tone, alpha);
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x - Math.cos(angle - 0.42) * size, y - Math.sin(angle - 0.42) * size);
    c.lineTo(x - Math.cos(angle + 0.42) * size, y - Math.sin(angle + 0.42) * size);
    c.closePath();
    c.fill();
  }

  hatch(b: Box, tone: Tone, alpha = 1, step = 4): void {
    const c = this.ctx;
    c.save();
    c.beginPath();
    c.rect(b.x, b.y, b.w, b.h);
    c.clip();
    c.strokeStyle = rgba(tone, alpha);
    c.lineWidth = 1;
    c.beginPath();
    for (let k = -b.h; k < b.w; k += step) {
      c.moveTo(b.x + k, b.y + b.h);
      c.lineTo(b.x + k + b.h, b.y);
    }
    c.stroke();
    c.restore();
  }

  paint(color: string, b: Box): void {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(b.x, b.y, b.w, b.h);
  }
}

export function inside(b: Box, x: number, y: number): boolean {
  return x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h;
}

export function fit(outer: Box, ratio: number): Box {
  const w = Math.min(outer.w, outer.h * ratio);
  const h = w / ratio;
  return { x: outer.x + (outer.w - w) / 2, y: outer.y + (outer.h - h) / 2, w, h };
}

export { hex };
