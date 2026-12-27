import type { Ink, Rect } from "./ink.ts";
import { Motion, easeOut } from "./motion.ts";
import { formatTokens, type ViewState } from "./scene.ts";
import { promptSegments, type Segment } from "./steps.ts";

export const TAPE_HEAD = 18;
export const TAPE_FOOT = 15;

function keyOf(s: Segment): string {
  return s.kind === "source" ? `source:${s.chunks[0]}` : s.kind;
}

export class Tape {
  readonly motion = new Motion();
  private box: Rect = { x: 0, y: 0, w: 1, h: 1 };
  private segments: readonly Segment[] = [];
  private keys: string[] = [];
  private state: ViewState | null = null;

  place(box: Rect): void {
    this.box = box;
  }

  show(v: ViewState, now: number, options: { readonly delay?: number; readonly step?: number; readonly fresh?: boolean } = {}): void {
    this.state = v;
    this.segments = promptSegments(v.corpus, v.run);
    const { budget } = v.run.prompt;
    const keys = this.segments.map(keyOf);
    if (options.fresh) this.motion.clear();
    for (const old of this.keys) if (!keys.includes(old)) this.motion.drop(old);
    this.segments.forEach((s, i) => {
      const to = [s.from / budget, s.tokens / budget, 1, 0];
      const known = this.motion.has(keys[i]);
      if (known) this.motion.set(keys[i], to, now, { span: 420 });
      else if (options.delay !== undefined) this.motion.set(keys[i], to, now, { from: [to[0], to[1], 0, -1], delay: options.delay + i * (options.step ?? 0), span: 320, ease: easeOut });
      else this.motion.set(keys[i], to, now, { from: [to[0], to[1], 0, 0], span: 420 });
    });
    this.keys = keys;
  }

  touch(v: ViewState): void {
    this.state = v;
  }

  busy(now: number): boolean {
    return this.motion.busy(now);
  }

  at(chunk: number): Rect | null {
    const { budget } = this.state?.run.prompt ?? { budget: 1 };
    const s = this.segments.find((x) => x.chunks.includes(chunk));
    if (!s) return null;
    return { x: this.box.x + (s.from / budget) * this.box.w, y: this.box.y, w: (s.tokens / budget) * this.box.w, h: this.box.h };
  }

  chunkAt(x: number, y: number): number | null {
    const { box } = this;
    if (y < box.y || y > box.y + box.h) return null;
    const budget = this.state?.run.prompt.budget ?? 1;
    const t = ((x - box.x) / box.w) * budget;
    const s = this.segments.find((q) => t >= q.from && t < q.from + q.tokens);
    return s?.chunks[0] ?? null;
  }

  draw(ink: Ink, now: number): void {
    const v = this.state;
    if (!v) return;
    const { p } = ink;
    const { box } = this;
    const { prompt } = v.run;
    const t = v.terms;
    const word = t.has("prompt") ? p.cyan : p.text;
    ink.halo("Prompt", box.x, box.y - 7, word, { weight: 600 });
    const total = `${formatTokens(prompt.used)} of ${formatTokens(prompt.budget)} tokens`;
    const total2 = prompt.leftOut.length ? `${prompt.leftOut.length} left out, ${total}` : total;
    ink.halo(total2, box.x + box.w, box.y - 7, t.has("budget") || t.has("tokens") || (t.has("left-out") && prompt.leftOut.length > 0) ? p.cyan : p.muted, { mono: true, align: "right", size: 11 });
    const usedX = box.x + (prompt.used / prompt.budget) * box.w;
    ink.tile({ x: usedX + 3, y: box.y + 3, w: box.x + box.w - usedX - 6, h: box.h - 6 }, "dots", p.rgba(p.text, 0.17));
    const brackets = this.segments.every((s) => s.kind !== "source" || (s.tokens / prompt.budget) * box.w >= 25);
    for (const [i, s] of this.segments.entries()) {
      const m = this.motion.at(this.keys[i], now);
      if (m[2] <= 0.01) continue;
      const r: Rect = { x: box.x + m[0] * box.w + 0.5, y: box.y + m[3] * 14, w: Math.max(1, m[1] * box.w - 1), h: box.h };
      ink.fade(m[2], () => this.segment(ink, v, s, r, brackets));
    }
    ink.box(box, t.has("budget") ? p.cyan : p.lineStrong);
    const q = this.segments[this.segments.length - 1];
    const qm = this.motion.at("question", now);
    const qx = box.x + (qm[0] + qm[1] / 2) * box.w;
    ink.text("Instructions", box.x, box.y + box.h + 12, t.has("instructions") ? p.cyan : p.muted, { size: 11 });
    if (q && qx > box.x + 96) ink.text("Question", Math.min(qx, box.x + box.w - 24), box.y + box.h + 12, t.has("question") ? p.cyan : p.muted, { size: 11, align: "center" });
  }

  private segment(ink: Ink, v: ViewState, s: Segment, r: Rect, brackets: boolean): void {
    const { p } = ink;
    const source = s.kind === "source";
    const lit = source ? v.terms.has("sources") || v.terms.has("topk") || (v.hover !== null && s.chunks.includes(v.hover)) : v.terms.has(s.kind);
    ink.fill(r, p.bg);
    ink.fill(r, source || lit ? p.rgba(p.cyan, lit ? 0.42 : 0.2) : p.rgba(p.text, 0.16));
    const scale = r.w / s.tokens;
    for (const [marks, color] of [
      [s.answer, p.lime],
      [s.outdated, p.coral],
    ] as const)
      for (const [a, b] of marks) {
        ink.fill({ x: r.x + a * scale, y: r.y, w: Math.max(1.5, (b - a) * scale), h: r.h }, p.rgba(color, 0.32));
        ink.fill({ x: r.x + a * scale, y: r.y + r.h - 3, w: Math.max(1.5, (b - a) * scale), h: 3 }, color);
      }
    ink.fill({ x: r.x, y: r.y, w: 1, h: r.h }, source ? p.rgba(p.cyan, 0.8) : p.rgba(p.text, 0.4));
    if (source && r.w >= 11) ink.text(brackets ? `[${s.n}]` : String(s.n), r.x + r.w / 2, r.y + r.h / 2 + 4, p.text, { mono: true, size: 11.5, align: "center" });
  }
}
