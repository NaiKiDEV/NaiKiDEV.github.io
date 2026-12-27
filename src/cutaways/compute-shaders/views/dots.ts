import { rgba, type Tone } from "../../shaders/palette.ts";
import type { Sheet } from "../../shaders/sheet.ts";

export interface Field {
  readonly x: number;
  readonly y: number;
  readonly cols: number;
  readonly pitch: number;
}

const patterns = new Map<string, HTMLCanvasElement>();

function cell(px: number, tone: Tone, hollow: boolean): HTMLCanvasElement {
  const key = `${px} ${tone} ${hollow}`;
  let c = patterns.get(key);
  if (!c) {
    c = document.createElement("canvas");
    c.width = px;
    c.height = px;
    const g = c.getContext("2d")!;
    g.beginPath();
    g.arc(px / 2, px / 2, px * (hollow ? 0.31 : 0.36), 0, Math.PI * 2);
    if (hollow) {
      g.strokeStyle = rgba(tone, 0.95);
      g.lineWidth = Math.max(1, px * 0.12);
      g.stroke();
    } else {
      g.fillStyle = rgba(tone, 1);
      g.fill();
    }
    patterns.set(key, c);
  }
  return c;
}

export function snapPitch(sheet: Sheet, pitch: number): number {
  return Math.max(1, Math.floor(pitch * sheet.dpr)) / sheet.dpr;
}

export function dotField(sheet: Sheet, f: Field, from: number, to: number, tone: Tone, hollow = false): void {
  if (to <= from) return;
  const c = sheet.ctx;
  const px = Math.round(f.pitch * sheet.dpr);
  const x = Math.round(f.x * sheet.dpr) / sheet.dpr;
  const y = Math.round(f.y * sheet.dpr) / sheet.dpr;
  const pattern = c.createPattern(cell(px, tone, hollow), "repeat")!;
  c.save();
  c.translate(x, y);
  pattern.setTransform(new DOMMatrix().scale(1 / sheet.dpr));
  c.fillStyle = pattern;
  const first = Math.floor(from / f.cols);
  const last = Math.floor((to - 1) / f.cols);
  for (let r = first; r <= last; r++) {
    const a = r === first ? from % f.cols : 0;
    const b = r === last ? ((to - 1) % f.cols) + 1 : f.cols;
    if (a === 0 && b === f.cols && r < last) {
      const rows = last - r;
      c.fillRect(0, r * f.pitch, f.cols * f.pitch, rows * f.pitch);
      r = last - 1;
      continue;
    }
    c.fillRect(a * f.pitch, r * f.pitch, (b - a) * f.pitch, f.pitch);
  }
  c.restore();
}
