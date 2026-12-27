import type { Face, Measure } from "./flow.ts";
import type { Palette } from "./palette.ts";

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export type Align = "left" | "center" | "right";

export interface TextOptions {
  readonly size?: number;
  readonly weight?: number;
  readonly mono?: boolean;
  readonly align?: Align;
  readonly max?: number;
}

type Pattern = "slash" | "bars" | "dots";

export class Ink {
  readonly ctx: CanvasRenderingContext2D;
  readonly p: Palette;
  dpr = 1;
  private readonly widths = new Map<string, Map<string, number>>();
  private readonly patterns = new Map<string, CanvasPattern>();
  private font = "";

  constructor(ctx: CanvasRenderingContext2D, p: Palette) {
    this.ctx = ctx;
    this.p = p;
  }

  begin(dpr: number, width: number, height: number): void {
    this.dpr = dpr;
    this.font = "";
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.globalAlpha = 1;
    this.ctx.clearRect(0, 0, width, height);
    this.ctx.textBaseline = "alphabetic";
  }

  forget(): void {
    this.widths.clear();
    this.font = "";
  }

  private face(size: number, weight: number, mono: boolean): string {
    return `${weight} ${size}px ${mono ? this.p.mono : this.p.sans}`;
  }

  private use(font: string): void {
    if (this.font === font) return;
    this.font = font;
    this.ctx.font = font;
  }

  private widthOf(text: string, font: string): number {
    let map = this.widths.get(font);
    if (!map) {
      map = new Map();
      this.widths.set(font, map);
    }
    let w = map.get(text);
    if (w === undefined) {
      this.use(font);
      w = this.ctx.measureText(text).width;
      map.set(text, w);
    }
    return w;
  }

  width(text: string, o: TextOptions = {}): number {
    return this.widthOf(text, this.face(o.size ?? 11.5, o.weight ?? 400, o.mono ?? false));
  }

  fontOf(size: number, face: Face): string {
    if (face === "title") return this.face(Math.round(size * 1.28 * 4) / 4, 620, false);
    if (face === "strong") return this.face(size, 620, false);
    return this.face(size, 400, face === "mono");
  }

  measure(size: number): Measure {
    return (text, face) => this.widthOf(text, this.fontOf(size, face));
  }

  faceText(text: string, x: number, y: number, size: number, face: Face, color: string): void {
    this.use(this.fontOf(size, face));
    this.ctx.textAlign = "left";
    this.ctx.fillStyle = color;
    this.ctx.fillText(text, x, y);
  }

  fit(text: string, max: number, o: TextOptions = {}): string {
    if (this.width(text, o) <= max) return text;
    let n = text.length;
    while (n > 1 && this.width(`${text.slice(0, n).trimEnd()}...`, o) > max) n--;
    return `${text.slice(0, n).trimEnd()}...`;
  }

  text(text: string, x: number, y: number, color: string, o: TextOptions = {}): void {
    const shown = o.max === undefined ? text : this.fit(text, o.max, o);
    this.use(this.face(o.size ?? 11.5, o.weight ?? 400, o.mono ?? false));
    this.ctx.textAlign = o.align ?? "left";
    this.ctx.fillStyle = color;
    this.ctx.fillText(shown, x, y);
  }

  halo(text: string, x: number, y: number, color: string, o: TextOptions = {}): void {
    const { ctx } = this;
    this.use(this.face(o.size ?? 11.5, o.weight ?? 400, o.mono ?? false));
    ctx.textAlign = o.align ?? "left";
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    ctx.strokeStyle = this.p.rgba(this.p.bg, 0.92);
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  fade(alpha: number, draw: () => void): void {
    if (alpha <= 0.004) return;
    const before = this.ctx.globalAlpha;
    this.ctx.globalAlpha = before * Math.min(1, alpha);
    draw();
    this.ctx.globalAlpha = before;
  }

  fill(r: Rect, color: string): void {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(r.x, r.y, r.w, r.h);
  }

  box(r: Rect, color: string, dash: readonly number[] = [], width = 1): void {
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash as number[]);
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, Math.max(0, r.w - 1), Math.max(0, r.h - 1));
    ctx.setLineDash([]);
  }

  line(x0: number, y0: number, x1: number, y1: number, color: string, width = 1, dash: readonly number[] = []): void {
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash as number[]);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  dot(x: number, y: number, r: number, color: string): void {
    this.ctx.fillStyle = color;
    this.ctx.beginPath();
    this.ctx.arc(x, y, r, 0, Math.PI * 2);
    this.ctx.fill();
  }

  ring(x: number, y: number, r: number, color: string, width = 1.2, dash: readonly number[] = []): void {
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash as number[]);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  thread(x0: number, y0: number, x1: number, y1: number, upright: boolean, color: string, width: number, part = 1, dash: readonly number[] = []): void {
    if (part <= 0) return;
    const { ctx } = this;
    const bend = upright ? (y1 - y0) * 0.5 : (x1 - x0) * 0.5;
    const ax = upright ? x0 : x0 + bend;
    const ay = upright ? y0 + bend : y0;
    const bx = upright ? x1 : x1 - bend;
    const by = upright ? y1 - bend : y1;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash as number[]);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    if (part >= 1) ctx.bezierCurveTo(ax, ay, bx, by, x1, y1);
    else {
      const steps = 18;
      for (let i = 1; i <= steps; i++) {
        const t = (i / steps) * part;
        const u = 1 - t;
        ctx.lineTo(u * u * u * x0 + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * x1, u * u * u * y0 + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * y1);
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  pattern(kind: Pattern, color: string): CanvasPattern | string {
    const key = `${kind} ${color} ${this.dpr}`;
    const had = this.patterns.get(key);
    if (had) return had;
    const unit = kind === "slash" ? 6 : kind === "bars" ? 3 : 4;
    const tile = document.createElement("canvas");
    const px = Math.max(1, Math.round(unit * this.dpr));
    tile.width = px;
    tile.height = px;
    const c = tile.getContext("2d");
    if (!c) return color;
    c.scale(px / unit, px / unit);
    c.fillStyle = color;
    c.strokeStyle = color;
    if (kind === "slash") {
      c.lineWidth = 1.1;
      c.beginPath();
      for (const o of [-6, 0, 6]) {
        c.moveTo(o - 1, 7);
        c.lineTo(o + 7, -1);
      }
      c.stroke();
    } else if (kind === "bars") {
      c.fillRect(0.5, 0, 1.4, unit);
    } else {
      c.beginPath();
      c.arc(2, 2, 1.25, 0, Math.PI * 2);
      c.fill();
    }
    const made = this.ctx.createPattern(tile, "repeat");
    if (!made) return color;
    made.setTransform(new DOMMatrix().scale(unit / px));
    this.patterns.set(key, made);
    return made;
  }

  tile(r: Rect, kind: Pattern, color: string): void {
    if (r.w <= 0 || r.h <= 0) return;
    const { ctx } = this;
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.fillStyle = this.pattern(kind, color);
    ctx.fillRect(0, 0, r.w, r.h);
    ctx.restore();
  }

  clip(r: Rect, draw: () => void): void {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    draw();
    ctx.restore();
    this.font = "";
  }
}
