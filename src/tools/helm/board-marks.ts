import type { Columns } from "./board-layout.ts";
import type { Board, Cell, Group } from "./board.ts";
import { NARROW, circle, cross, easeInOut, hatch, lerp, line, type Frame } from "./draw.ts";
import { rgba } from "./palette.ts";

export function drawSpans(f: Frame, board: Board, cols: Columns, g: Group, y: number, rh: number, p: number, moving: boolean, alpha: number): void {
  const { ctx, colors } = f;
  const narrow = f.width < NARROW;
  const top = y + 0.5;
  const tall = (a: number, b: number): number => (b - a + 1) * rh - 1;
  const right = cols.mergedX - 4;
  ctx.globalAlpha = alpha;
  g.spans.forEach((s, i) => {
    if (!s) return;
    const x = (cols.x[i] ?? 0) + (narrow ? 4 : 3);
    const w = (cols.w[i] ?? 0) - (narrow ? 8 : 6);
    const h = tall(s.from, s.to);
    const tone = colors.tones[board.columns[i]?.tone ?? "chart"];
    const wins = s.fate === "wins";
    const stop = g.spans.findIndex((o, k) => k > i && o !== null);
    const blocked = (cols.x[stop < 0 ? i : stop] ?? 0) - 6;
    const e = easeInOut(p);
    const x1 = wins ? lerp(x + w, right, e) : stop < 0 ? x + w : moving ? lerp(right, blocked, e) : blocked;
    if (x1 > x + w) {
      ctx.fillStyle = rgba(wins ? tone : colors.muted, wins ? 0.13 : 0.08);
      ctx.fillRect(x + w, top, x1 - x - w, h);
      ctx.strokeStyle = rgba(wins ? tone : colors.muted, wins ? 0.55 : 0.35);
      line(ctx, x + w, top, x1, top);
      line(ctx, x + w, top + h, x1, top + h);
      if (!wins && p > 0.6) {
        ctx.strokeStyle = colors.muted;
        ctx.lineWidth = 2;
        line(ctx, blocked, top - 1, blocked, top + h + 1);
        ctx.lineWidth = 1;
      }
    }
  });
  ctx.globalAlpha = 1;
}

export function drawFrames(f: Frame, board: Board, cols: Columns, g: Group, y: number, rh: number, p: number): void {
  const { ctx, colors } = f;
  const narrow = f.width < NARROW;
  const top = y + 0.5;
  g.spans.forEach((s, i) => {
    if (!s) return;
    const x = Math.round((cols.x[i] ?? 0) + (narrow ? 4 : 3)) + 0.5;
    const w = (cols.w[i] ?? 0) - (narrow ? 8 : 7);
    const h = (s.to - s.from + 1) * rh - 1;
    const tone = colors.tones[board.columns[i]?.tone ?? "chart"];
    if (s.fate !== "wins") {
      ctx.strokeStyle = rgba(colors.muted, 0.3);
      hatch(ctx, x, top, w * p, h);
    }
    ctx.strokeStyle = s.fate === "wins" ? rgba(tone, 0.75) : rgba(colors.muted, 0.6);
    ctx.strokeRect(x, top, w, h);
  });
  if (g.merged && p === 1) {
    ctx.strokeStyle = rgba(colors.tones[board.columns[g.winner]?.tone ?? "chart"], 0.75);
    ctx.strokeRect(Math.round(cols.mergedX + 3) + 0.5, top, cols.mergedW - 7, (g.merged.to - g.merged.from + 1) * rh - 1);
  }
}

export function drawMark(f: Frame, x: number, y: number, c: Cell, tone: string): void {
  const { ctx, colors } = f;
  ctx.fillStyle = tone;
  ctx.strokeStyle = c.fate === "removes" ? colors.error : c.fate === "wins" ? tone : colors.muted;
  if (c.fate === "removes") cross(ctx, x, y, 3.5);
  else {
    circle(ctx, x, y, c.fate === "joins" ? 1.5 : 3);
    if (c.fate === "wins" || c.fate === "joins") ctx.fill();
    else {
      ctx.fillStyle = colors.bg;
      ctx.fill();
      ctx.stroke();
    }
  }
}

export function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let n = text.length - 1;
  while (n > 1 && ctx.measureText(`${text.slice(0, n)}...`).width > width) n--;
  return `${text.slice(0, n)}...`;
}
