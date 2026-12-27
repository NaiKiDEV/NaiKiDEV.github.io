import type { Ink, Rect } from "./ink.ts";
import { answerTokens } from "./metrics.ts";
import { MiniPrompt } from "./mini-prompt.ts";
import { Motion } from "./motion.ts";
import type { Ranked } from "./rank.ts";
import { chunkLabel, finalList, formatScore, formatTokens, type ViewState } from "./scene.ts";
import type { Hit } from "./view.ts";

const ROW = 20;
const HEAD = 18;
const DOT = 5.5;

export class SidePanel {
  private readonly motion = new Motion();
  private readonly prompt = new MiniPrompt();
  private box: Rect = { x: 0, y: 0, w: 1, h: 1 };
  private state: ViewState | null = null;
  private rows: readonly Ranked[] = [];
  private tokens: boolean[] = [];
  private prefix = "";
  private dotsTop = 0;
  private promptTop = 0;
  private perRow = 1;
  left = 0;

  place(box: Rect): void {
    this.box = box;
    this.left = box.x;
  }

  busy(now: number): boolean {
    return this.motion.busy(now) || this.prompt.busy(now);
  }

  show(v: ViewState, now: number, fresh: boolean, delay: number): void {
    const { run, corpus } = v;
    const { box } = this;
    const count = Math.max(6, Math.min(9, Math.floor((box.h * 0.4) / ROW)));
    const first = run.firstRelevant;
    this.rows = run.final.slice(0, count);
    if (first !== null && first > count) this.rows = [...run.final.slice(0, count - 1), run.final[first - 1]];
    const spans = run.top.map((r) => {
      const c = run.variant.chunks[r.chunk];
      const s = run.settings.parents && c.parent ? c.parent : c;
      return { doc: c.doc, start: s.start, end: s.end };
    });
    this.tokens = answerTokens(corpus.docs, run.question.passages, spans);
    this.perRow = Math.floor(box.w / DOT);
    this.dotsTop = box.y + HEAD + count * ROW + 34;
    this.promptTop = this.dotsTop + Math.ceil(Math.max(1, this.tokens.length) / this.perRow) * DOT + 36;
    if (!this.tokens.length) this.promptTop = this.dotsTop + 22;
    this.prompt.place({ x: box.x, y: this.promptTop, w: box.w, h: box.y + box.h - this.promptTop - 1 });
    const prefix = run.variant.spec.id;
    if (fresh || prefix !== this.prefix) this.motion.clear();
    const known = new Set(this.rows.map((r) => `${prefix}:${r.chunk}`));
    this.rows.forEach((r, i) => {
      const id = `${prefix}:${r.chunk}`;
      const y = box.y + HEAD + i * ROW + ROW / 2;
      if (this.motion.has(id)) this.motion.set(id, [y, 1], now, { span: 480 });
      else if (fresh) this.motion.snap(id, [y, 1]);
      else this.motion.set(id, [y, 1], now, { from: [y, 0], delay: delay + i * 25, span: 260 });
    });
    if (this.state && prefix === this.prefix) for (const r of this.state.run.variant.chunks.keys()) if (!known.has(`${prefix}:${r}`)) this.motion.drop(`${prefix}:${r}`);
    this.prefix = prefix;
    this.state = v;
    this.prompt.show(v, now, fresh, delay);
  }

  touch(v: ViewState): void {
    this.state = v;
  }

  rowAt(chunk: number, now: number): number | null {
    const m = this.motion.at(`${this.prefix}:${chunk}`, now);
    return m.length && m[1] > 0.6 ? m[0] : null;
  }

  anchor(chunk: number): Rect | null {
    const i = this.rows.findIndex((r) => r.chunk === chunk);
    return i < 0 ? null : { x: this.box.x, y: this.box.y + HEAD + i * ROW, w: this.box.w, h: ROW };
  }

  hit(x: number, y: number): Hit | null {
    const { box } = this;
    if (x < box.x) return null;
    const i = Math.floor((y - box.y - HEAD) / ROW);
    const v = this.state;
    if (v && i >= 0 && i < this.rows.length) return { chunk: this.rows[i].chunk, doc: v.run.variant.chunks[this.rows[i].chunk].doc };
    const chunk = v ? this.prompt.chunkAt(x, y, v.run.prompt.budget) : null;
    return chunk === null ? null : { chunk, doc: null };
  }

  draw(ink: Ink, now: number): void {
    const v = this.state;
    if (!v) return;
    const { p } = ink;
    const { box } = this;
    const { run, terms } = v;
    const list = finalList(run);
    const k = run.settings.k;
    ink.text("Ranking", box.x, box.y + 9, terms.has("ranking") ? p.cyan : p.text, { weight: 600 });
    ink.text(list === "vector" ? "similarity" : "score", box.x + box.w, box.y + 9, terms.has("similarity") ? p.cyan : p.muted, { size: 11, align: "right" });
    this.rows.forEach((r) => {
      const m = this.motion.at(`${this.prefix}:${r.chunk}`, now);
      if (!m.length) return;
      ink.fade(m[1], () => {
        const top = r.rank <= k;
        const here = run.variant.chunks[r.chunk].doc === v.doc;
        const y = m[0];
        if (v.hover === r.chunk) ink.fill({ x: box.x - 2, y: y - ROW / 2 + 1, w: box.w + 2, h: ROW - 2 }, p.rgba(p.text, 0.1));
        else if (top) ink.fill({ x: box.x - 2, y: y - ROW / 2 + 0.5, w: box.w + 2, h: ROW - 1 }, p.rgba(p.cyan, terms.has("topk") ? 0.26 : 0.12));
        const rank = String(r.rank);
        ink.text(rank, box.x + 14, y + 4, top ? p.cyan : p.muted, { mono: true, size: 12, align: "right" });
        const relevant = run.relevant.has(r.chunk);
        const outdated = run.outdated.has(r.chunk);
        if (relevant) ink.fill({ x: box.x + 20, y: y - 2.5, w: 6, h: 6 }, p.lime);
        else if (outdated) ink.box({ x: box.x + 20, y: y - 2.5, w: 6, h: 6 }, p.coral, [], 1.5);
        ink.text(chunkLabel(v.corpus, run.variant, r.chunk), box.x + 31, y + 4, top || here ? p.text : p.muted, { max: box.w - 72, weight: here ? 600 : 400 });
        ink.text(formatScore(list, r.score), box.x + box.w, y + 4, top ? p.text : p.muted, { mono: true, size: 11, align: "right" });
      });
    });
    const cut = box.y + HEAD + Math.min(k, this.rows.length) * ROW;
    if (k <= this.rows.length) ink.line(box.x - 2, cut, box.x + box.w, cut, p.cyan, 1, [4, 3]);

    const found = this.tokens.filter(Boolean).length;
    ink.text("Answer", box.x, this.dotsTop - 8, terms.has("relevant") ? p.cyan : p.text, { weight: 600 });
    ink.text(this.tokens.length ? `${found} of ${this.tokens.length} tokens` : "in no document", box.x + box.w, this.dotsTop - 8, p.muted, { size: 11, align: "right" });
    this.tokens.forEach((got, i) => {
      const x = box.x + (i % this.perRow) * DOT + DOT / 2;
      const y = this.dotsTop + Math.floor(i / this.perRow) * DOT + DOT / 2;
      if (got) ink.dot(x, y, 2, p.lime);
      else ink.ring(x, y, 1.5, p.rgba(p.lime, 0.55), 0.8);
    });
    const { prompt } = run;
    ink.text("Prompt", box.x, this.promptTop - 8, terms.has("prompt") ? p.cyan : p.text, { weight: 600 });
    ink.text(`${formatTokens(prompt.used)} of ${formatTokens(prompt.budget)}`, box.x + box.w, this.promptTop - 8, terms.has("budget") || terms.has("tokens") ? p.cyan : p.muted, { mono: true, size: 11, align: "right" });
    this.prompt.draw(ink, v, now);
  }
}
