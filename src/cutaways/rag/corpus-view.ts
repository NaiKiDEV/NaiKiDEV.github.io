import { charAtPoint, layoutPage, lineSegments, spanRects, type PageLayout, type Rect } from "./pages.ts";
import { palette, setupCanvas, type Palette } from "./palette.ts";
import { promptStatus, type ViewState } from "./scene.ts";
import type { Span } from "./types.ts";

const COLS = 80;
const LABEL = 15;
const GAP_X = 12;
const GAP_Y = 10;
const PAD = 3;

interface Placed {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export class CorpusView {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private colors: Palette;
  private layouts: PageLayout[] = [];
  private placed: Placed[] = [];
  private s = 1;
  private p = 2;
  private width = 0;
  private height = 0;
  private texts: readonly string[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D context");
    this.ctx = ctx;
    this.colors = palette();
  }

  private arrange(texts: readonly string[]): void {
    if (texts !== this.texts) {
      this.texts = texts;
      this.layouts = texts.map((t) => layoutPage(t, COLS));
    }
    const n = this.layouts.length;
    let best: { score: number; cols: number; s: number; p: number } | null = null;
    for (let cols = 2; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const pageW = (this.width - (cols - 1) * GAP_X) / cols;
      const s = (pageW - PAD * 2) / COLS;
      let units = 0;
      for (let r = 0; r < rows; r++) units += Math.max(...this.layouts.slice(r * cols, r * cols + cols).map((l) => l.height));
      const avail = this.height - rows * (LABEL + GAP_Y + PAD * 2);
      const p = Math.min(3, avail / units);
      const score = Math.min(s, p / 1.35);
      if (p > 0 && (!best || score > best.score)) best = { score, cols, s, p };
    }
    if (!best) return;
    this.s = best.s;
    this.p = best.p;
    const cols = best.cols;
    const pageW = (this.width - (cols - 1) * GAP_X) / cols;
    this.placed = [];
    let y = 0;
    for (let r = 0; r * cols < n; r++) {
      const row = this.layouts.slice(r * cols, r * cols + cols);
      const rowH = Math.max(...row.map((l) => l.height)) * this.p + PAD * 2;
      row.forEach((l, i) => this.placed.push({ x: i * (pageW + GAP_X), y: y + LABEL, w: pageW, h: l.height * this.p + PAD * 2 }));
      y += LABEL + rowH + GAP_Y;
    }
  }

  resize(): void {
    const { width, height } = setupCanvas(this.canvas, this.ctx);
    this.width = width;
    this.height = height;
    this.colors = palette();
    this.texts = [];
  }

  private rect(page: Placed, r: Rect): Rect {
    return { x: page.x + PAD + r.x * this.s, y: page.y + PAD + r.y * this.p, w: r.w * this.s, h: r.h * this.p };
  }

  private shape(page: Placed, layout: PageLayout, span: Span): Rect[] {
    return spanRects(layout, span.start, span.end).map((r) => this.rect(page, r));
  }

  private outline(rects: Rect[]): void {
    const ctx = this.ctx;
    ctx.beginPath();
    for (const r of rects) ctx.rect(Math.round(r.x) + 0.5, Math.round(r.y) + 0.5, Math.max(1, Math.round(r.w) - 1), Math.max(1, Math.round(r.h) - 1));
  }

  private fill(rects: Rect[], color: string): void {
    this.ctx.fillStyle = color;
    for (const r of rects) this.ctx.fillRect(r.x, r.y, r.w, r.h);
  }

  private hatch(rects: Rect[], color: string, step = 3): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    for (const r of rects) ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const minX = Math.min(...rects.map((r) => r.x));
    const maxX = Math.max(...rects.map((r) => r.x + r.w));
    const minY = Math.min(...rects.map((r) => r.y));
    const maxY = Math.max(...rects.map((r) => r.y + r.h));
    for (let x = minX - (maxY - minY); x < maxX; x += step) {
      ctx.moveTo(x, maxY);
      ctx.lineTo(x + (maxY - minY), minY);
    }
    ctx.stroke();
    ctx.restore();
  }

  draw(v: ViewState): void {
    const { ctx, colors: c } = this;
    const { corpus, run } = v;
    const docs = corpus.docs;
    this.arrange(docs.map((d) => d.text));
    ctx.clearRect(0, 0, this.width, this.height);
    const variant = run.variant;
    const rankOf = new Map(run.top.map((r) => [r.chunk, r.rank]));
    const k = Math.max(1, run.top.length);
    const t = v.terms;
    const focusBound = t.has("chunk") || t.has("boundary");
    const focusRel = t.has("relevant");
    const focusTop = t.has("topk");
    const focusHeader = t.has("header");
    const focusDoc = t.has("corpus") || t.has("document");
    const mono = c.mono;

    docs.forEach((doc, d) => {
      const page = this.placed[d];
      const layout = this.layouts[d];
      if (!page || !layout) return;
      const chunks = variant.chunks.map((ch, i) => ({ ch, i })).filter((x) => x.ch.doc === d);
      const hasTop = chunks.some((x) => rankOf.has(x.i));

      const docRanks = chunks.map((x) => rankOf.get(x.i)).filter((r): r is number => r !== undefined).sort((a, b) => a - b);
      ctx.textBaseline = "alphabetic";
      ctx.font = `400 10px ${mono}`;
      const rankText = docRanks.join(" ");
      const rw = rankText ? ctx.measureText(rankText).width : 0;
      ctx.fillStyle = c.cyan;
      if (rankText) ctx.fillText(rankText, page.x + page.w - rw, page.y - 4);
      ctx.font = `400 11px ${c.sans}`;
      ctx.fillStyle = hasTop ? c.text : c.muted;
      ctx.fillText(fit(ctx, doc.short, page.w - rw - 6), page.x, page.y - 4);

      ctx.fillStyle = c.surface;
      ctx.fillRect(page.x, page.y, page.w, page.h);
      ctx.strokeStyle = focusDoc ? c.cyan : c.rgba(c.text, 0.16);
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(page.x) + 0.5, Math.round(page.y) + 0.5, Math.round(page.w) - 1, Math.round(page.h) - 1);

      chunks.forEach(({ ch }, j) => {
        if (j % 2 === 1) this.fill(this.shape(page, layout, ch), c.rgba(c.text, 0.045));
      });

      for (const { ch, i } of chunks) {
        const rank = rankOf.get(i);
        if (rank === undefined) continue;
        const rects = this.shape(page, layout, ch);
        const strength = 0.34 - (0.2 * (rank - 1)) / Math.max(1, k - 1);
        const status = promptStatus(run, i);
        if (status?.kind === "left") this.hatch(rects, c.rgba(c.cyan, 0.45));
        else this.fill(rects, c.rgba(c.cyan, focusTop ? strength + 0.12 : strength));
        if (run.settings.parents && ch.parent) {
          ctx.setLineDash([2, 2]);
          ctx.strokeStyle = c.rgba(c.cyan, t.has("parent") ? 0.95 : 0.6);
          this.outline(this.shape(page, layout, ch.parent));
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      for (let j = 1; j < chunks.length; j++) {
        const prev = chunks[j - 1].ch;
        const cur = chunks[j].ch;
        if (cur.start < prev.end) this.hatch(this.shape(page, layout, { start: cur.start, end: prev.end }), t.has("overlap") ? c.accent : c.rgba(c.text, 0.32), 2.5);
      }

      const inTop = (char: number): boolean => chunks.some(({ ch, i }) => rankOf.has(i) && ch.start <= char && char < ch.end);
      for (const line of layout.lines) {
        const x = page.x + PAD + line.indent * this.s;
        const y = page.y + PAD + line.y * this.p;
        const len = (line.end - line.start) * line.scale * this.s;
        const lit = inTop(line.start) || inTop(Math.max(line.start, line.end - 1));
        const head = line.kind === "title" || line.kind === "heading";
        const base = head ? (focusHeader ? c.cyan : c.rgba(c.text, 0.62)) : lit ? c.rgba(c.text, 0.6) : c.rgba(c.text, 0.27);
        ctx.fillStyle = base;
        const h = Math.max(1, this.p * (line.kind === "title" ? 0.62 : head ? 0.5 : 0.36));
        const yy = y + (this.p - h) / 2;
        if (line.kind === "rule") {
          ctx.fillRect(x, y + this.p * 0.25, Math.min(len, COLS * this.s), 1);
        } else if (line.kind === "row") {
          const edges = [0, ...line.cells.map((cx) => cx * this.s), Math.min(len, COLS * this.s)];
          for (let e = 0; e + 1 < edges.length; e++) {
            const w = edges[e + 1] - edges[e] - 2 * this.s;
            if (w > 0) ctx.fillRect(x + edges[e] + this.s, yy, w * 0.82, h);
          }
        } else {
          if (line.kind === "item" && line.indent === 0) ctx.fillRect(x, yy, this.s * 0.9, h);
          const off = line.kind === "item" && line.indent === 0 ? 2 * this.s : 0;
          ctx.fillRect(x + off, yy, Math.max(1, len - off), h);
        }
      }

      for (const { ch } of chunks.slice(1)) {
        const r = this.shape(page, layout, { start: ch.start, end: ch.start + 1 })[0];
        if (!r) continue;
        ctx.fillStyle = focusBound ? c.cyan : c.rgba(c.text, 0.42);
        ctx.fillRect(Math.round(r.x), Math.round(r.y), page.x + page.w - PAD - Math.round(r.x), 1);
        if (r.x > page.x + PAD + 0.5) ctx.fillRect(page.x + PAD, Math.round(r.y + this.p), Math.round(r.x) - page.x - PAD, 1);
        ctx.fillRect(Math.round(r.x), Math.round(r.y), 1, Math.max(1, Math.round(this.p)));
        ctx.fillRect(Math.round(page.x + page.w) + 1, Math.round(r.y), 4, 1);
      }

      for (const p of run.question.passages) {
        if (p.doc !== d) continue;
        const rects = this.shape(page, layout, p);
        if (!rects.length) continue;
        const top = Math.min(...rects.map((r) => r.y));
        const bottom = Math.max(...rects.map((r) => r.y + r.h));
        const mid = (top + bottom) / 2;
        const tall = Math.max(6, bottom - top);
        ctx.fillStyle = p.kind === "outdated" ? c.coral : c.lime;
        const w = focusRel ? 3 : 2;
        ctx.fillRect(page.x - w - 2, mid - tall / 2, w, tall);
        const h = Math.max(1, this.p * (focusRel ? 0.5 : 0.36));
        for (const seg of lineSegments(layout, p.start, p.end)) {
          const r = this.rect(page, seg);
          ctx.fillRect(r.x, r.y + (this.p - h) / 2, r.w, h);
        }
      }

      if (v.hover !== null && variant.chunks[v.hover]?.doc === d) {
        const ch = variant.chunks[v.hover];
        ctx.strokeStyle = c.text;
        ctx.lineWidth = 1;
        this.outline(this.shape(page, layout, ch));
        ctx.stroke();
      }
    });
  }

  hit(clientX: number, clientY: number, v: ViewState): number | null {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const d = this.placed.findIndex((p) => x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h);
    if (d < 0) return null;
    const page = this.placed[d];
    const char = charAtPoint(this.layouts[d], (x - page.x - PAD) / this.s, (y - page.y - PAD) / this.p);
    if (char === null) return null;
    const ranks = new Map(v.run.top.map((r) => [r.chunk, r.rank]));
    const hits: number[] = [];
    v.run.variant.chunks.forEach((ch, i) => {
      if (ch.doc === d && ch.start <= char && char < ch.end) hits.push(i);
    });
    hits.sort((a, b) => (ranks.get(a) ?? 99) - (ranks.get(b) ?? 99) || b - a);
    return hits[0] ?? null;
  }
}

function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let n = text.length;
  while (n > 1 && ctx.measureText(`${text.slice(0, n)}...`).width > width) n--;
  return n > 1 ? `${text.slice(0, n).trimEnd()}...` : "";
}
