import { axisRange, onAxis, type AxisRange } from "./axis-layout.ts";
import { bm25Parts, idf, terms as termsOf, type Bm25Index, type TermPart } from "./bm25.ts";
import type { Ink, Rect } from "./ink.ts";
import type { ListId } from "./preset.ts";
import { RRF_K, rrfParts, type RrfPart } from "./rank.ts";
import type { Column, Slot } from "./ranking-layout.ts";
import { finalList, formatScore, listOf, type ViewState } from "./scene.ts";

export const NAME = 104;

export class Evidence {
  private readonly indexOf: (chunking: string) => Bm25Index;
  private readonly parts = new Map<number, TermPart[]>();
  private readonly fused = new Map<number, (RrfPart | null)[]>();
  private readonly ranges = new Map<ListId, AxisRange>();

  constructor(indexOf: (chunking: string) => Bm25Index) {
    this.indexOf = indexOf;
  }

  show(v: ViewState): void {
    const { run } = v;
    this.parts.clear();
    this.fused.clear();
    this.ranges.clear();
    if (run.lists.fused) {
      const n = Math.max(run.settings.candidates, run.settings.k);
      const lists = [run.lists.keyword.slice(0, n), run.lists.vector.slice(0, n)];
      for (const r of run.lists.fused.slice(0, 60)) this.fused.set(r.chunk, rrfParts(lists, r.chunk));
    }
    for (const list of ["vector", "reranked"] as const) {
      const scores = listOf(run, list).map((r) => r.score);
      if (scores.length) this.ranges.set(list, axisRange(scores, list === "vector" ? 0.1 : 2));
    }
  }

  private termParts(v: ViewState, chunk: number): TermPart[] {
    let parts = this.parts.get(chunk);
    if (!parts) {
      parts = bm25Parts(this.indexOf(v.run.variant.spec.id), chunk, v.run.question.text);
      this.parts.set(chunk, parts);
    }
    return parts;
  }

  draw(ink: Ink, v: ViewState, list: ListId, slot: Slot, r: Rect): void {
    const { p } = ink;
    const { run } = v;
    const { chunk, score } = slot;
    if (list === "keyword") {
      const most = run.lists.keyword[0]?.score ?? 1;
      let x = r.x;
      for (const part of this.termParts(v, chunk)) {
        const w = (part.score / most) * r.w;
        if (w > 1) {
          const box: Rect = { x, y: r.y, w: Math.max(1, w - 1.5), h: r.h };
          const label = ink.width(part.term, { size: 11 });
          if (w > label + 7) {
            ink.fill(box, p.rgba(p.accent, 0.24));
            ink.text(part.term, x + 4, r.y + r.h - 3, p.text, { size: 11 });
          } else ink.tile(box, "bars", p.rgba(p.accent, 0.75));
          ink.fill({ x, y: r.y + r.h - 1.5, w: box.w, h: 1.5 }, p.accent);
        }
        x += w;
      }
      return;
    }
    if (list === "fused") {
      const [keyword, vector] = this.fused.get(chunk) ?? [null, null];
      const most = 2 / (RRF_K + 1);
      let x = r.x;
      for (const [part, color, kind] of [
        [keyword, p.accent, "bars"],
        [vector, p.blue, "dots"],
      ] as const) {
        if (!part) continue;
        const w = (part.score / most) * r.w;
        ink.tile({ x, y: r.y, w: w - 2, h: r.h }, kind, p.rgba(color, 0.75));
        const label = `1/${RRF_K + part.rank}`;
        const lw = ink.width(label, { mono: true, size: 11 }) + 6;
        if (w > lw + 8) {
          ink.fill({ x: x + (w - lw) / 2 - 1, y: r.y - 0.5, w: lw, h: r.h + 1 }, p.bg);
          ink.text(label, x + w / 2 - 1, r.y + r.h - 2.5, color, { mono: true, size: 11, align: "center" });
        }
        x += w;
      }
      return;
    }
    const range = this.ranges.get(list);
    if (!range) return;
    const y = r.y + r.h / 2 + 0.5;
    ink.line(r.x, y, r.x + r.w, y, p.rgba(p.text, 0.22));
    for (const t of range.ticks) ink.line(onAxis(range, t, r.x, r.w), y - 3, onAxis(range, t, r.x, r.w), y + 3, p.rgba(p.text, 0.22));
    const at = onAxis(range, score, r.x, r.w);
    const kept = run.top.some((q) => q.chunk === chunk);
    const color = kept && list === finalList(run) ? p.cyan : list === "vector" ? p.blue : p.text;
    ink.line(r.x, y, at, y, p.rgba(color, 0.65), 1.4);
    ink.dot(at, y, 3.6, color);
  }

  band(ink: Ink, v: ViewState, c: Column, width: number): void {
    const { p } = ink;
    const { run } = v;
    if (c.list === "keyword") {
      this.weights(ink, v, width);
      return;
    }
    if (c.list === "fused") {
      ink.text("Score", c.x, 11, p.text, { weight: 600 });
      const y = 20;
      ink.tile({ x: c.x, y, w: 26, h: 12 }, "bars", p.rgba(p.accent, 0.75));
      ink.text("1 / (60 + keyword rank)", c.x + 34, y + 10, p.text, { size: 11.5 });
      const w = ink.width("1 / (60 + keyword rank)") + 50;
      ink.text("+", c.x + w - 6, y + 10, p.muted);
      ink.tile({ x: c.x + w + 8, y, w: 26, h: 12 }, "dots", p.rgba(p.blue, 0.75));
      ink.text("1 / (60 + vector rank)", c.x + w + 42, y + 10, p.text, { size: 11.5, max: width - c.x - w - 42 });
      return;
    }
    const range = this.ranges.get(c.list);
    if (!range) return;
    const list = listOf(run, c.list);
    const scoreW = ink.width(formatScore(c.list, list[0].score), { mono: true, size: 11.5 });
    const x = c.x + 26 + NAME;
    const w = c.w - 26 - NAME - scoreW - 12;
    const y = 27;
    ink.text(c.list === "vector" ? `All ${list.length} chunks` : `${list.length} candidates`, c.x, y + 4, p.muted, { size: 11 });
    ink.line(x, y, x + w, y, p.rgba(p.text, 0.3));
    const kept = new Set(run.top.map((r) => r.chunk));
    for (const r of [...list].reverse()) {
      const at = onAxis(range, r.score, x, w);
      const color = run.relevant.has(r.chunk) ? p.lime : kept.has(r.chunk) ? p.cyan : p.rgba(p.text, 0.5);
      ink.line(at, y - (run.relevant.has(r.chunk) ? 9 : 5), at, y + 5, color, kept.has(r.chunk) || run.relevant.has(r.chunk) ? 1.8 : 1);
    }
    const every = range.ticks.length > 7 ? 2 : 1;
    range.ticks.forEach((t, i) => {
      if (i % every === 0) ink.text(c.list === "vector" ? t.toFixed(1) : t.toFixed(0), onAxis(range, t, x, w), y - 11, p.muted, { mono: true, size: 11, align: "center" });
    });
  }

  private weights(ink: Ink, v: ViewState, width: number): void {
    const { p } = ink;
    const index = this.indexOf(v.run.variant.spec.id);
    const words = [...new Set(termsOf(v.run.question.text))].map((term) => ({ term, weight: index.df.has(term) ? idf(index, term) : 0 }));
    ink.text("Weight of each word", 0, 9, p.muted, { size: 11 });
    const most = Math.max(...words.map((w) => w.weight), 1);
    const texts = words.map((w) => ink.width(w.term, { size: 12.5, weight: 600 }));
    const room = width - 14 * (words.length - 1);
    const unit = Math.min(12, room / words.reduce((n, w) => n + w.weight + 0.6, 0));
    let x = 0;
    words.forEach((w, i) => {
      const bar = w.weight * unit;
      const cell = Math.max(texts[i], bar);
      ink.text(w.term, x, 26, w.weight ? p.text : p.muted, { size: 12.5, weight: 600 });
      ink.tile({ x, y: 31, w: bar, h: 7 }, "bars", p.rgba(p.accent, w.weight > most * 0.7 ? 1 : 0.7));
      if (!w.weight) ink.line(x, 34, x + texts[i], 34, p.muted, 1, [2, 2]);
      x += cell + 14;
    });
  }
}
