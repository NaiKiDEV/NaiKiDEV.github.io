import type { Bind, Cell, Join, Mark } from "./compare.ts";
import { marksPitch, type Layout, type Rect } from "./geometry.ts";
import { rgba, type Palette } from "./palette.ts";

export interface Brush {
  readonly ctx: CanvasRenderingContext2D;
  readonly colors: Palette;
  readonly char: number;
}

function fit(text: string, chars: number, keep: "start" | "end" | "middle"): string {
  const room = Math.max(4, Math.floor(chars));
  if (text.length <= room) return text;
  if (keep === "start") return `${text.slice(0, room - 3)}...`;
  if (keep === "end") return `...${text.slice(text.length - room + 3)}`;
  const tail = Math.floor((room - 3) * 0.4);
  return `${text.slice(0, room - 3 - tail)}...${text.slice(text.length - tail)}`;
}

function fitType(text: string, chars: number): string {
  const room = Math.max(4, Math.floor(chars));
  if (text.length <= room) return text;
  const dot = text.lastIndexOf(".");
  const parts = text.slice(0, dot < 0 ? text.length : dot).split("_");
  const tail = dot < 0 ? "" : text.slice(dot);
  while (parts.length > 1) {
    parts.shift();
    const out = `...${parts.join("_")}${tail}`;
    if (out.length <= room) return out;
  }
  return fit(text, chars, "end");
}

function markColor(m: Mark, c: Palette): string {
  if (m.level === "unknown") return c.unknown;
  switch (m.tone) {
    case "new":
      return c.create;
    case "next":
    case "past":
      return c.change;
    case "forces":
      return c.destroy;
    case "drift":
    case "recorded":
      return c.drift;
    default:
      return c.text;
  }
}

function drawMark(b: Brush, m: Mark, x: number, y: number, size: number, alpha: number): void {
  const { ctx } = b;
  const color = markColor(m, b.colors);
  if (m.level === "none") {
    const lit = m.tone !== "plain";
    ctx.fillStyle = rgba(lit ? color : b.colors.muted, (lit ? 0.95 : 0.55) * alpha);
    const d = lit ? 2.4 : 1.4;
    ctx.fillRect(x - d / 2, y - d / 2, d, d);
    return;
  }
  const w = size * 0.62;
  const h = size * 1.5;
  if (m.level === "unknown") {
    ctx.strokeStyle = rgba(color, alpha);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, size * 0.45, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }
  if (m.level === "secret") {
    ctx.strokeStyle = rgba(m.tone === "plain" ? b.colors.text : color, alpha);
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 3;
      const r = size * 0.55;
      ctx.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r);
      ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    ctx.stroke();
    return;
  }
  if (m.tone === "drift" || m.tone === "recorded") {
    const r = size * 0.78;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r * 0.8, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r * 0.8, y);
    ctx.closePath();
    if (m.tone === "drift") {
      ctx.fillStyle = rgba(color, alpha);
      ctx.fill();
    } else {
      ctx.strokeStyle = rgba(color, alpha);
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    return;
  }
  if (m.tone === "past") {
    ctx.strokeStyle = rgba(color, 0.9 * alpha);
    ctx.lineWidth = 1;
    ctx.strokeRect(x - w / 2 + 0.25, y - h / 2 + 0.5, w - 0.5, h - 1);
    return;
  }
  ctx.fillStyle = rgba(color, (m.tone === "plain" ? 0.62 : 1) * alpha);
  const tall = m.tone === "forces" ? 3 : 0;
  ctx.fillRect(x - w / 2, y - h / 2 - tall / 2, w, h + tall);
}

export function marksY(l: Layout, r: Rect): number {
  return l.narrow ? r.y + r.h / 2 : r.y + r.h * (l.compact ? 0.74 : 0.82);
}

export function marksX(l: Layout, r: Rect): number {
  return r.x + (l.narrow ? 5 : 9.5);
}

export function drawMarks(b: Brush, l: Layout, marks: readonly Mark[], x: number, y: number, w: number, alpha: number, onlyMarked = false): void {
  const p = marksPitch(l, w, marks.length);
  const size = l.narrow ? Math.min(4.6, p * 1.2) : Math.min(6.8, p * 1.05);
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i]!;
    if (onlyMarked && m.level === "none") continue;
    drawMark(b, m, x + i * p, y, size, alpha);
  }
}

const SHORT: Readonly<Record<string, string>> = {
  "known after apply": "after apply",
  "deleted outside": "deleted",
  "read during apply": "after apply",
  "removed block": "removed",
};

export function drawCell(b: Brush, l: Layout, cell: Cell, column: 0 | 1 | 2, r: Rect, alpha: number, warn: boolean): void {
  if (alpha <= 0.01 || r.w < 4) return;
  const { ctx, colors: c } = b;
  const { x, y, w, h } = r;
  const px = x + 0.5;
  const py = Math.round(y) + 0.5;
  if (cell.look === "solid") {
    ctx.fillStyle = rgba(c.text, 0.055 * alpha);
    ctx.fillRect(x, y, w, h);
  } else {
    const color = cell.look === "doomed" ? c.destroy : cell.look === "slot" ? c.lineStrong : c.muted;
    ctx.strokeStyle = rgba(color, (cell.look === "slot" || cell.look === "doomed" ? 0.9 : 0.6) * alpha);
    ctx.lineWidth = 1;
    ctx.setLineDash(cell.look === "slot" ? [3, 3] : cell.look === "stale" ? [1, 3] : []);
    ctx.strokeRect(px, py, w - 1, Math.round(h) - 1);
    ctx.setLineDash([]);
    if (cell.look === "doomed") hatch(b, r, alpha);
  }
  const lost = cell.body === "deleted outside";
  const later = cell.body === "known after apply" || cell.body === "read during apply";
  if (l.narrow) {
    if (cell.look === "slot" && !cell.marks.some((m) => m.level === "unknown")) {
      ctx.font = `400 11px ${c.mono}`;
      ctx.fillStyle = rgba(lost ? c.drift : later ? c.unknown : c.muted, alpha);
      ctx.fillText(fit(SHORT[cell.body] ?? cell.body, (w - 6) / b.char, "start"), x + 4, y + h / 2 + 4);
      return;
    }
    drawMarks(b, l, cell.marks, marksX(l, r), marksY(l, r), w, alpha);
    return;
  }
  const chars = (w - 14) / b.char;
  const left = x + 7;
  const y1 = y + h * 0.27;
  const y2 = y + h * 0.55;
  ctx.font = `400 11px ${c.mono}`;
  if (cell.look === "slot") {
    ctx.fillStyle = rgba(lost ? c.drift : later ? c.unknown : c.muted, alpha);
    const line = cell.marks.length ? y + h * (l.compact ? 0.4 : 0.43) : y + h / 2 + 4;
    ctx.fillText(fit(cell.body, chars, "start"), left, line);
    if (cell.marks.length) drawMarks(b, l, cell.marks, marksX(l, r), marksY(l, r), w, alpha);
    return;
  }
  const soft = cell.look === "stale" ? 0.6 : 1;
  if (l.compact) line(b, cell, column, left, y + h * 0.4, chars, alpha * soft, warn);
  else if (column === 1) {
    const address = fitType(cell.head, chars);
    const dot = address.lastIndexOf(".") + 1;
    ctx.fillStyle = rgba(c.muted, alpha);
    ctx.fillText(address.slice(0, dot), left, y1);
    ctx.fillStyle = rgba(warn ? c.change : c.text, alpha);
    ctx.fillText(address.slice(dot), left + dot * b.char, y1);
    ctx.fillStyle = rgba(c.text, 0.84 * alpha);
    ctx.fillText(fit(cell.body, chars, "middle"), left, y2);
  } else {
    ctx.fillStyle = rgba(c.muted, alpha * soft);
    ctx.fillText(fitType(cell.head, chars), left, y1);
    ctx.fillStyle = rgba(warn ? c.change : c.text, alpha * soft);
    if (column === 0) ctx.font = `500 12px ${c.mono}`;
    ctx.fillText(fit(cell.body, column === 0 ? (w - 14) / (b.char * 1.09) : chars, column === 0 ? "start" : "middle"), left, y2);
    ctx.font = `400 11px ${c.mono}`;
  }
  const my = marksY(l, r);
  drawMarks(b, l, cell.marks, marksX(l, r), my, w, alpha * soft);
  if (cell.tag) {
    const tagW = cell.tag.length * b.char;
    const used = 10 + cell.marks.length * marksPitch(l, w, cell.marks.length);
    if (used + tagW + 12 < w) {
      ctx.fillStyle = rgba(cell.tag === "old" || cell.tag === "run 1" ? c.text : c.muted, alpha);
      ctx.fillText(cell.tag, x + w - 8 - tagW, my + 4);
    } else if (cell.look === "doomed" || cell.tag === "run 1") {
      ctx.fillStyle = c.bg;
      ctx.fillRect(x + w - 14 - tagW, my - 7, tagW + 10, 13);
      ctx.fillStyle = rgba(c.text, alpha);
      ctx.fillText(cell.tag, x + w - 8 - tagW, my + 4);
    }
  }
}

function line(b: Brush, cell: Cell, column: 0 | 1 | 2, x: number, y: number, chars: number, alpha: number, warn: boolean): void {
  const { ctx, colors: c } = b;
  if (column === 2) {
    ctx.fillStyle = rgba(c.text, alpha);
    ctx.fillText(fit(cell.body, chars, "middle"), x, y);
    return;
  }
  const address = column === 0 ? fitType(`${cell.head}.${cell.body}`, chars) : fit(cell.head.slice(cell.head.lastIndexOf(".") + 1), Math.max(chars * 0.5, chars - cell.body.length - 2), "start");
  const dot = address.lastIndexOf(".") + 1;
  ctx.fillStyle = rgba(c.muted, alpha);
  ctx.fillText(address.slice(0, dot), x, y);
  ctx.fillStyle = rgba(warn ? c.change : c.text, alpha);
  ctx.fillText(address.slice(dot), x + dot * b.char, y);
  if (column === 0) return;
  const id = fit(cell.body, chars - address.length - 2, "middle");
  ctx.fillStyle = rgba(c.text, 0.84 * alpha);
  ctx.fillText(id, x + (Math.floor(chars) - id.length) * b.char, y);
}

function hatch(b: Brush, r: Rect, alpha: number): void {
  const { ctx, colors: c } = b;
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  ctx.strokeStyle = rgba(c.destroy, 0.16 * alpha);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = -r.h; i < r.w; i += 6) {
    ctx.moveTo(r.x + i, r.y + r.h);
    ctx.lineTo(r.x + i + r.h, r.y);
  }
  ctx.stroke();
  ctx.restore();
}

function broken(b: Brush, x0: number, x1: number, y: number, color: string, alpha: number): void {
  const { ctx } = b;
  const mid = (x0 + x1) / 2;
  const half = Math.min(3, (x1 - x0) / 5);
  ctx.strokeStyle = rgba(color, alpha);
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(mid - half, y);
  ctx.moveTo(mid + half, y);
  ctx.lineTo(x1, y);
  ctx.moveTo(mid - half - 1.5, y + 4);
  ctx.lineTo(mid - half + 1.5, y - 4);
  ctx.moveTo(mid + half - 1.5, y + 4);
  ctx.lineTo(mid + half + 1.5, y - 4);
  ctx.stroke();
}

function straight(b: Brush, x0: number, y0: number, x1: number, y1: number, color: string, alpha: number, dash: number[] = []): void {
  const { ctx } = b;
  ctx.strokeStyle = rgba(color, alpha);
  ctx.lineWidth = 1.2;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  if (y0 === y1) ctx.lineTo(x1, y1);
  else {
    const mid = (x0 + x1) / 2;
    ctx.bezierCurveTo(mid, y0, mid, y1, x1, y1);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

function addressY(l: Layout, r: Rect): number {
  return l.narrow ? r.y + r.h / 2 : Math.round(r.y + r.h * (l.compact ? 0.4 : 0.27) - 4) + 0.5;
}

function idY(l: Layout, r: Rect): number {
  return l.narrow ? r.y + r.h / 2 : Math.round(r.y + r.h * (l.compact ? 0.4 : 0.55) - 4) + 0.5;
}

export function drawJoin(b: Brush, l: Layout, join: Join, config: Rect, state: Rect, real: Rect, alpha: number): void {
  const c = b.colors;
  const x0 = config.x + config.w;
  const x1 = state.x;
  const y = addressY(l, config);
  if (join === "same") straight(b, x0, y, x1, y, c.text, 0.45 * alpha);
  else if (join === "change") broken(b, x0, x1, y, c.change, alpha);
  else if (join === "stale") straight(b, x0, y, x1, y, c.muted, 0.6 * alpha, [2, 3]);
  else if (join === "moved") {
    straight(b, x0, idY(l, config), x1, addressY(l, state), c.change, alpha);
  } else if (join === "import") {
    const top = l.narrow ? config.y + 3 : config.y + 7.5;
    straight(b, x0, top, real.x, top, c.read, alpha, [4, 3]);
    arrow(b, real.x, top, c.read, alpha);
  }
}

function arrow(b: Brush, x: number, y: number, color: string, alpha: number): void {
  const { ctx } = b;
  ctx.fillStyle = rgba(color, alpha);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - 5, y - 3);
  ctx.lineTo(x - 5, y + 3);
  ctx.closePath();
  ctx.fill();
}

export function drawBind(b: Brush, l: Layout, bind: Bind, state: Rect, real: Rect, alpha: number): void {
  const c = b.colors;
  const x0 = state.x + state.w;
  const x1 = real.x;
  const y0 = idY(l, state);
  const y1 = idY(l, real);
  if (bind === "same") straight(b, x0, y0, x1, y1, c.text, 0.45 * alpha);
  else if (bind === "drift") broken(b, x0, x1, y0, c.drift, alpha);
  else if (bind === "read") straight(b, x0, y0, x1, y1, c.read, 0.9 * alpha, [1.5, 3]);
  else if (bind === "forget") {
    const mid = (x0 + x1) / 2;
    straight(b, x0, y0, mid - 4, y0, c.muted, alpha, [2, 2]);
  }
}
