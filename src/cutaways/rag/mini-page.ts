import type { Ink, Rect } from "./ink.ts";
import { layoutPage, type PageLayout } from "./pages.ts";
import type { ViewState } from "./scene.ts";

const COLUMNS = 46;
const layouts = new Map<string, PageLayout>();

function layoutOf(text: string): PageLayout {
  let l = layouts.get(text);
  if (!l) {
    l = layoutPage(text, COLUMNS);
    layouts.set(text, l);
  }
  return l;
}

function rowOf(l: PageLayout, char: number): number {
  let y = 0;
  for (const line of l.lines) {
    if (line.start > char) break;
    y = line.y;
  }
  return y;
}

export interface Piece extends Rect {
  readonly chunk: number;
}

export function pagePieces(v: ViewState, doc: number, page: Rect, gap: number): Piece[] {
  const { text } = v.corpus.docs[doc];
  const l = layoutOf(text);
  const out: Piece[] = [];
  v.run.variant.chunks.forEach((c, chunk) => {
    if (c.doc !== doc) return;
    const from = c.start === 0 ? 0 : rowOf(l, c.start) / l.height;
    const to = c.end >= text.length ? 1 : rowOf(l, c.end) / l.height;
    const y = page.y + from * page.h;
    out.push({ chunk, x: page.x, y, w: page.w, h: Math.max(1.5, (to - from) * page.h - (to < 1 ? gap : 0)) });
  });
  return out;
}

export interface MiniStyle {
  readonly lines: boolean;
  readonly gap: number;
}

export function drawMiniPage(ink: Ink, v: ViewState, doc: number, page: Rect, pieces: readonly Piece[], style: MiniStyle): void {
  const { p, ctx } = ink;
  const { run } = v;
  const layout = layoutOf(v.corpus.docs[doc].text);
  const scale = page.h / layout.height;
  const edge = v.terms.has("corpus") || v.terms.has("document") ? p.cyan : p.rgba(p.text, 0.26);
  ctx.fillStyle = p.rgba(p.text, 0.075);
  for (const s of pieces) ctx.fillRect(s.x, s.y, s.w, s.h);
  for (const r of run.top) {
    const s = pieces.find((x) => x.chunk === r.chunk);
    if (s) ink.fill(s, p.rgba(p.cyan, v.hover === r.chunk ? 0.55 : 0.34));
  }
  if (v.hover !== null && !run.top.some((r) => r.chunk === v.hover)) {
    const s = pieces.find((x) => x.chunk === v.hover);
    if (s) ink.fill(s, p.rgba(p.text, 0.22));
  }
  if (style.lines) {
    const pad = 3;
    const unit = (page.w - pad * 2) / layout.cols;
    for (const strong of [false, true]) {
      ctx.fillStyle = p.rgba(p.text, strong ? 0.85 : 0.4);
      for (const l of layout.lines) {
        if ((l.kind === "title" || l.kind === "heading") !== strong || l.kind === "rule") continue;
        ctx.fillRect(page.x + pad + l.indent * unit, page.y + l.y * scale + scale * 0.3, Math.max(2, (l.end - l.start) * l.scale * unit), Math.max(0.7, scale * 0.42));
      }
    }
  }
  for (const passage of run.question.passages) {
    if (passage.doc !== doc) continue;
    const a = page.y + (rowOf(layout, passage.start) / layout.height) * page.h;
    const b = page.y + ((rowOf(layout, passage.end - 1) + 1) / layout.height) * page.h;
    const color = passage.kind === "answer" ? p.lime : p.coral;
    ink.fill({ x: page.x, y: a, w: page.w, h: Math.max(2, b - a) }, p.rgba(color, 0.4));
    ink.fill({ x: page.x + page.w + 1.5, y: a, w: 2, h: Math.max(2, b - a) }, color);
  }
  if (v.terms.has("chunk") || v.terms.has("boundary")) for (const s of pieces) ink.box({ x: s.x - 1, y: s.y - 0.5, w: s.w + 2, h: s.h + 1 }, p.cyan);
  else {
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const s of pieces) ctx.rect(Math.round(s.x) + 0.5, Math.round(s.y) + 0.5, Math.round(s.w) - 1, Math.max(1, Math.round(s.h) - 1));
    ctx.stroke();
  }
}
