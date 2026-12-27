import { rgba, type Tone } from "./palette.ts";
import type { Box, Sheet } from "./sheet.ts";

export function title(sheet: Sheet, x: number, y: number, name: string, note = "", width = Infinity): void {
  sheet.text(name, x, y + 11, { size: 12.5 });
  if (!note) return;
  const at = x + sheet.measure(name, 12.5) + 9;
  if (at + sheet.measure(note) <= x + width) sheet.text(note, at, y + 11, { tone: "muted" });
}

export interface Mark {
  readonly mark: "fill" | "hatch" | "dot" | "ring" | "line" | "dash" | "frame";
  readonly tone: Tone;
  readonly text: string;
  readonly alpha?: number;
  readonly brief?: string;
}

export function legend(sheet: Sheet, area: Box, marks: readonly Mark[]): void {
  let at = area.x;
  const wide = marks.reduce((s, m) => s + 34 + sheet.measure(m.text), -18) > area.w;
  const y = area.y + area.h + 17;
  for (const m of marks) {
    const b = { x: at, y: y - 9, w: 10, h: 10 };
    const mid = b.y + 5;
    if (m.mark === "fill") sheet.block(b, m.tone, m.alpha ?? 0.8);
    else if (m.mark === "hatch") {
      sheet.hatch(b, m.tone, 0.9, 4);
      sheet.frame(b, { tone: m.tone, alpha: 0.6 });
    } else if (m.mark === "dot") sheet.dot(at + 5, mid, 2.6, m.tone, m.alpha ?? 1);
    else if (m.mark === "ring") sheet.ring(at + 5, mid, 2.8, { tone: m.tone, width: 1.1 });
    else if (m.mark === "frame") sheet.frame(b, { tone: m.tone, width: 1.5 });
    else sheet.line([[at, mid], [at + 11, mid]], { tone: m.tone, width: 1.5, alpha: m.alpha ?? 1, ...(m.mark === "dash" ? { dash: [3, 2.5] } : {}) });
    const text = wide ? (m.brief ?? m.text) : m.text;
    sheet.text(text, at + 16, y, { tone: "muted" });
    at += 16 + sheet.measure(text) + (wide ? 11 : 18);
  }
}

export function inset(b: Box, by: number): Box {
  return { x: b.x + by, y: b.y + by, w: Math.max(0, b.w - by * 2), h: Math.max(0, b.h - by * 2) };
}

export function mixBox(a: Box, b: Box, t: number): Box {
  const k = (p: number, q: number): number => p + (q - p) * t;
  return { x: k(a.x, b.x), y: k(a.y, b.y), w: k(a.w, b.w), h: k(a.h, b.h) };
}

export function part(b: Box, cols: number, rows: number, col: number, row: number, w = 1, h = 1): Box {
  return { x: b.x + (col / cols) * b.w, y: b.y + (row / rows) * b.h, w: (w / cols) * b.w, h: (h / rows) * b.h };
}

export function rules(sheet: Sheet, b: Box, cols: number, rows: number, tone: Tone, alpha: number): void {
  const c = sheet.ctx;
  c.strokeStyle = rgba(tone, alpha);
  c.lineWidth = 1;
  c.beginPath();
  for (let i = 1; i < cols; i++) {
    const x = sheet.crisp(b.x + (i / cols) * b.w);
    c.moveTo(x, b.y);
    c.lineTo(x, b.y + b.h);
  }
  for (let i = 1; i < rows; i++) {
    const y = sheet.crisp(b.y + (i / rows) * b.h);
    c.moveTo(b.x, y);
    c.lineTo(b.x + b.w, y);
  }
  c.stroke();
}

export function pickFrame(sheet: Sheet, b: Box): void {
  sheet.frame(b, { tone: "bg", width: 3.5, alpha: 0.75 });
  sheet.frame(b, { tone: "cyan", width: 1.75 });
}

export function square(box: Box, left = true): Box {
  const side = Math.min(box.w, box.h);
  return { x: left ? box.x : box.x + box.w - side, y: box.y, w: side, h: side };
}

export class Pixmap {
  readonly canvas = document.createElement("canvas");
  private readonly ctx = this.canvas.getContext("2d")!;
  private key: unknown[] = [];

  fill(key: unknown[], cols: number, rows: number, color: (i: number) => ArrayLike<number> | null): this {
    if (key.length === this.key.length && key.every((k, i) => k === this.key[i])) return this;
    this.key = key;
    this.canvas.width = cols;
    this.canvas.height = rows;
    const image = this.ctx.createImageData(cols, rows);
    for (let i = 0; i < cols * rows; i++) {
      const c = color(i);
      if (!c) continue;
      for (let k = 0; k < 3; k++) image.data[i * 4 + k] = Math.round(Math.min(1, Math.max(0, c[k] ?? 0)) * 255);
      image.data[i * 4 + 3] = 255;
    }
    this.ctx.putImageData(image, 0, 0);
    return this;
  }

  draw(sheet: Sheet, b: Box): void {
    sheet.ctx.imageSmoothingEnabled = false;
    sheet.ctx.drawImage(this.canvas, b.x, b.y, b.w, b.h);
  }
}
