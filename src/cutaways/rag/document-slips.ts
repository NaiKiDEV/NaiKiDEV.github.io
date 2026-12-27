import { headerLines } from "./chunk.ts";
import type { FittedSheet } from "./document-layout.ts";
import type { Ink, Rect } from "./ink.ts";
import type { ViewState } from "./scene.ts";
import { slipOutline, type SlipBox } from "./slips.ts";
import type { SheetWord } from "./typeset.ts";

export class DocumentSlips {
  readonly fitted: FittedSheet;
  readonly doc: number;
  readonly chunks: readonly number[];
  readonly boxes: readonly SlipBox[];
  private readonly pad: number;

  constructor(fitted: FittedSheet, doc: number, chunks: readonly number[], boxes: readonly SlipBox[], pad: number) {
    this.fitted = fitted;
    this.doc = doc;
    this.chunks = chunks;
    this.boxes = boxes;
    this.pad = pad;
  }

  draw(ink: Ink, v: ViewState, lit: number, kept: (chunk: number) => number): void {
    if (lit > 0.01) this.parents(ink, v, lit);
    const { boxes } = this;
    boxes.forEach((b, i) => {
      const chunk = this.chunks[i] ?? null;
      this.slip(ink, v, b, chunk, boxes[i - 1] ?? null, boxes[i + 1] ?? null, chunk === null ? 0 : kept(chunk) * lit);
    });
  }

  private parents(ink: Ink, v: ViewState, lit: number): void {
    const { p } = ink;
    const { chunks } = v.run.variant;
    const { pad } = this;
    const { width } = this.fitted.sheet;
    let i = 0;
    while (i < this.chunks.length) {
      const parent = chunks[this.chunks[i]].parent;
      if (!parent) return;
      let j = i;
      while (j + 1 < this.chunks.length && chunks[this.chunks[j + 1]].parent?.start === parent.start) j++;
      const used = v.run.settings.parents && v.run.top.some((r) => chunks[r.chunk].doc === this.doc && chunks[r.chunk].parent?.start === parent.start);
      const grow = 4;
      const r: Rect = { x: -pad - grow + 1, y: this.boxes[i].top - grow, w: width + (pad + grow) * 2 - 2, h: this.boxes[j].bottom - this.boxes[i].top + grow * 2 };
      const strong = v.terms.has("parent");
      ink.fade(lit, () => {
        if (used) ink.fill(r, p.rgba(p.cyan, 0.13));
        ink.box(r, used || strong ? p.cyan : p.rgba(p.text, 0.5), used ? [] : [4, 3], strong ? 2 : 1);
      });
      i = j + 1;
    }
  }

  private slip(ink: Ink, v: ViewState, b: SlipBox, chunk: number | null, before: SlipBox | null, after: SlipBox | null, kept: number): void {
    const { p, ctx } = ink;
    const { sheet, size } = this.fitted;
    const { terms } = v;
    const hover = chunk !== null && v.hover === chunk;
    const points = slipOutline(sheet, b, this.pad - 1);
    ctx.beginPath();
    points.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.closePath();
    ctx.fillStyle = p.surface;
    ctx.fill();
    if (kept > 0) {
      ctx.fillStyle = p.rgba(p.cyan, (hover ? 0.22 : 0.13) * kept);
      ctx.fill();
    } else if (hover) {
      ctx.fillStyle = p.rgba(p.text, 0.06);
      ctx.fill();
    }
    const edges = terms.has("chunk") || terms.has("boundary") || (terms.has("topk") && kept > 0.5);
    ctx.lineWidth = edges ? 1.8 : 1.2;
    ctx.strokeStyle = edges ? p.cyan : p.rgba(p.text, 0.3);
    ctx.stroke();
    if (kept > 0 && !edges) {
      ctx.strokeStyle = p.rgba(p.cyan, 0.85 * kept);
      ctx.stroke();
    }
    if (chunk !== null && b.added > 0.5) {
      const c = v.run.variant.chunks[chunk];
      const line = headerLines(v.corpus.docs[c.doc], v.corpus.structures[c.doc], c).join(", ");
      const y = b.top + 2;
      ink.fill({ x: -this.pad + 2, y, w: sheet.width + this.pad * 2 - 4, h: sheet.lead + 0.5 }, p.rgba(p.violet, terms.has("header") ? 0.3 : 0.14));
      ink.text(line, 0, y + sheet.lead * 0.76, p.violet, { size, weight: 620, max: sheet.width });
    }
    const shared = p.rgba(p.accent, terms.has("overlap") ? 0.75 : 0.42);
    if (before && before.to > b.from) this.bands(b, b.from, Math.min(before.to, b.to), (r) => ink.tile(r, "slash", shared));
    if (after && after.from < b.to) this.bands(b, Math.max(after.from, b.from), b.to, (r) => ink.tile(r, "slash", shared));
    for (const passage of v.run.question.passages) {
      if (passage.doc !== this.doc) continue;
      const color = passage.kind === "answer" ? p.lime : p.coral;
      const strong = passage.kind === "answer" && terms.has("relevant");
      this.passage(b, passage.start, passage.end, (r) => {
        ink.fill(r, p.rgba(color, strong ? 0.36 : 0.2));
        if (passage.kind === "answer") ink.fill({ x: r.x, y: r.y + r.h - 1.4, w: r.w, h: 1.4 }, color);
        else ink.line(r.x, r.y + r.h - 1, r.x + r.w, r.y + r.h - 1, color, 1.4, [3, 2]);
      });
    }
    this.words(ink, v, b, kept);
  }

  private bands(b: SlipBox, from: number, to: number, paint: (r: Rect) => void): void {
    const { words, lines, width } = this.fitted.sheet;
    const { pad } = this;
    let i = from;
    while (i < to) {
      const line = words[i].line;
      let j = i;
      while (j + 1 < to && words[j + 1].line === line) j++;
      const l = lines[line];
      const x0 = i === l.first ? -pad + 2 : words[i].x - 2;
      const x1 = j === l.last - 1 ? width + pad - 2 : words[j].x + words[j].w + 2;
      paint({ x: x0, y: l.y + b.shift, w: x1 - x0, h: l.h });
      i = j + 1;
    }
  }

  private passage(b: SlipBox, start: number, end: number, paint: (r: Rect) => void): void {
    const { words, lines, lead } = this.fitted.sheet;
    const inside = (w: SheetWord): boolean => w.end > start && w.start < end;
    let i = b.from;
    while (i < b.to) {
      const a = words[i];
      if (!inside(a)) {
        i++;
        continue;
      }
      let last = a;
      let j = i + 1;
      while (j < b.to && inside(words[j]) && words[j].line === a.line && words[j].dy === a.dy && words[j].x - last.x - last.w < 20) last = words[j++];
      paint({ x: a.x - 1.5, y: lines[a.line].y + a.dy + b.shift + 0.5, w: last.x + last.w - a.x + 3, h: Math.min(lead * lines[a.line].scale, lines[a.line].h) - 0.5 });
      i = j;
    }
  }

  private words(ink: Ink, v: ViewState, b: SlipBox, kept: number): void {
    const { p } = ink;
    const { sheet, size } = this.fitted;
    const { words, lines } = sheet;
    const gap = ink.measure(size)(" ", "body") + 1.6;
    const heads = v.terms.has("header");
    let i = b.from;
    while (i < b.to) {
      const a = words[i];
      let text = a.text;
      let j = i + 1;
      while (j < b.to && words[j].line === a.line && words[j].dy === a.dy && words[j].x - words[j - 1].x - words[j - 1].w < gap) text += ` ${words[j++].text}`;
      const line = lines[a.line];
      const read = line.scale >= 1 ? 1 : Math.max(0, (line.scale - 0.92) / 0.08);
      if (read < 1) {
        const last = words[j - 1];
        const thick = 1.8 + Math.max(0, line.scale - 0.5) * 5;
        ink.fill({ x: a.x, y: line.y + b.shift + a.dy + sheet.lead * line.scale * 0.42 - thick / 2, w: last.x + last.w - a.x, h: thick }, p.rgba(p.text, (0.34 + 0.2 * kept) * (1 - read)));
      }
      if (read <= 0) {
        i = j;
        continue;
      }
      const single = line.kind === "title" || line.kind === "heading" ? line.h : sheet.lead;
      const base = line.y + b.shift + a.dy + single / 2 + size * (a.face === "title" ? 0.45 : 0.35);
      const color = a.face === "body" ? p.rgba(p.text, 0.74 + 0.22 * kept) : heads ? p.cyan : p.text;
      if (line.bullet && i === line.first) ink.fill({ x: 1, y: base - size * 0.36, w: 4.5, h: 1.3 }, p.rgba(p.text, 0.7));
      ink.fade(read, () => ink.faceText(text, a.x, base, size, a.face, color));
      i = j;
    }
  }
}
