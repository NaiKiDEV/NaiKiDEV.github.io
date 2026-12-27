import type { Ink, Rect } from "./ink.ts";
import { Motion } from "./motion.ts";
import type { ViewState } from "./scene.ts";
import { promptSegments, type Segment } from "./steps.ts";

export class MiniPrompt {
  private readonly motion = new Motion();
  private segments: readonly Segment[] = [];
  private keys: string[] = [];
  private box: Rect = { x: 0, y: 0, w: 1, h: 1 };

  place(box: Rect): void {
    this.box = box;
  }

  show(v: ViewState, now: number, fresh: boolean, delay = 0): void {
    this.segments = promptSegments(v.corpus, v.run);
    const { budget } = v.run.prompt;
    if (fresh) this.motion.clear();
    const keys = this.segments.map((s) => (s.kind === "source" ? `${v.run.variant.spec.id}:${s.chunks[0]}` : s.kind));
    for (const old of this.keys) if (!keys.includes(old)) this.motion.drop(old);
    this.segments.forEach((s, i) => {
      const to = [s.from / budget, s.tokens / budget, 1];
      if (this.motion.has(keys[i])) this.motion.set(keys[i], to, now, { span: 420 });
      else if (fresh) this.motion.snap(keys[i], to);
      else this.motion.set(keys[i], to, now, { from: [to[0], to[1], 0], delay, span: 380 });
    });
    this.keys = keys;
  }

  busy(now: number): boolean {
    return this.motion.busy(now);
  }

  chunkAt(x: number, y: number, budget: number): number | null {
    const { box } = this;
    if (x < box.x || x > box.x + box.w || y < box.y || y > box.y + box.h) return null;
    const t = ((y - box.y) / box.h) * budget;
    return this.segments.find((s) => t >= s.from && t < s.from + s.tokens)?.chunks[0] ?? null;
  }

  draw(ink: Ink, v: ViewState, now: number): void {
    const { p } = ink;
    const { box } = this;
    const { prompt } = v.run;
    const end = box.y + (prompt.used / prompt.budget) * box.h;
    ink.tile({ x: box.x + 4, y: end + 4, w: box.w - 8, h: box.y + box.h - end - 8 }, "dots", p.rgba(p.text, 0.14));
    this.segments.forEach((s, i) => {
      const m = this.motion.at(this.keys[i], now);
      const r: Rect = { x: box.x + 1, y: box.y + m[0] * box.h + 0.5, w: box.w - 2, h: Math.max(1, m[1] * box.h - 1) };
      ink.fade(m[2], () => this.block(ink, v, s, r));
    });
    ink.box(box, v.terms.has("budget") || v.terms.has("prompt") ? p.cyan : p.lineStrong);
  }

  private block(ink: Ink, v: ViewState, s: Segment, r: Rect): void {
    const { p, ctx } = ink;
    const source = s.kind === "source";
    const lit = source ? v.terms.has("sources") || (v.hover !== null && s.chunks.includes(v.hover)) : v.terms.has(s.kind);
    ink.fill(r, p.bg);
    ink.fill(r, source || lit ? p.rgba(p.cyan, lit ? 0.4 : 0.15) : p.rgba(p.text, 0.07));
    const pitch = 4.2;
    const rows = Math.floor((r.h - 3) / pitch);
    const x0 = r.x + (source ? 25 : 8);
    const room = r.w - (source ? 33 : 16);
    ctx.fillStyle = p.rgba(p.text, source ? 0.42 : 0.3);
    for (let i = 0; i < rows; i++) ctx.fillRect(x0, r.y + 3 + i * pitch, i === rows - 1 ? room * 0.6 : room, 1.6);
    const scale = r.h / s.tokens;
    for (const [marks, color] of [
      [s.answer, p.lime],
      [s.outdated, p.coral],
    ] as const)
      for (const [a, b] of marks) {
        ink.fill({ x: x0 - 3, y: r.y + a * scale, w: room + 6, h: Math.max(2, (b - a) * scale) }, p.rgba(color, 0.4));
        ink.fill({ x: r.x + r.w - 3, y: r.y + a * scale, w: 3, h: Math.max(2, (b - a) * scale) }, color);
      }
    ink.fill({ x: r.x, y: r.y + r.h, w: r.w, h: 1 }, p.rgba(p.text, 0.2));
    if (source && r.h >= 9) ink.text(`[${s.n}]`, r.x + 3, r.y + Math.min(13, r.h / 2 + 4), p.cyan, { mono: true, size: 11 });
  }
}
