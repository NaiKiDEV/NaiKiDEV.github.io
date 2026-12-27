import type { Placed } from "./flow.ts";
import type { Ink, Rect } from "./ink.ts";
import type { Block } from "./prompt-layout.ts";
import { rowRect } from "./prompt-layout.ts";
import { chunkLabel, type ViewState } from "./scene.ts";
import { drawPlaced, layoutSlip, slipWords } from "./slip-text.ts";
import { repeatStarts, sentSpan, type FillStep } from "./steps.ts";

const SIZE = 11;
const LEAD = 14;
const HEAD = 56;

export class PromptSide {
  private rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  private compact = false;
  private steps: readonly FillStep[] = [];
  private readonly texts = new Map<number, Placed[]>();

  place(rect: Rect, compact: boolean): void {
    this.rect = rect;
    this.compact = compact;
    this.texts.clear();
  }

  show(steps: readonly FillStep[]): void {
    this.steps = steps;
    this.texts.clear();
  }

  row(i: number): Rect {
    return rowRect(this.rect, this.steps.length, i);
  }

  rowOf(chunk: number): Rect {
    return this.row(Math.max(0, this.steps.findIndex((s) => s.chunk === chunk)));
  }

  head(ink: Ink, v: ViewState): void {
    const { p } = ink;
    const { rect } = this;
    const { k } = v.run.settings;
    ink.text(this.compact ? "Top" : "Retrieved", rect.x, 11, v.terms.has("ranking") || v.terms.has("topk") ? p.cyan : p.text, { size: 12, weight: 600 });
    ink.text(this.compact ? String(k) : `Top ${k}`, rect.x + rect.w, 11, p.muted, { size: 11, align: "right" });
  }

  draw(ink: Ink, v: ViewState, landed: number, trying: number | null, settled: (chunk: number) => { x: number; y: number } | null): void {
    this.head(ink, v);
    this.steps.forEach((s, i) => {
      const r = this.row(i);
      const down = i < landed;
      const left = s.outcome === "left" && down;
      const lit = v.hover === s.chunk || (left && v.terms.has("left-out")) || (v.run.relevant.has(s.chunk) && v.terms.has("relevant"));
      const y = r.y + Math.min(16, r.h / 2);
      const end = left ? null : down ? settled(s.chunk) : null;
      const { p } = ink;
      if (end) ink.thread(r.x - 2, y, end.x, end.y, false, p.rgba(p.cyan, lit ? 1 : 0.55), lit ? 2 : 1.3);
      if (left && trying !== s.chunk) {
        ink.line(r.x - 16, y, r.x - 2, y, p.muted, 1.2, [2, 2]);
        ink.line(r.x - 16, y - 4, r.x - 16, y + 4, p.muted, 1.2);
      }
      ink.fill(r, left ? p.bg : p.surface);
      if (!left) ink.fill(r, p.rgba(p.cyan, lit ? 0.2 : down ? 0.05 : 0.12));
      ink.box(r, left ? (lit ? p.text : p.muted) : p.rgba(p.cyan, lit ? 1 : 0.5), left ? [4, 3] : []);
      if (this.compact) this.drawSmall(ink, v, s, r, left);
      else this.drawRow(ink, v, s, r, left, down);
    });
  }

  private drawSmall(ink: Ink, v: ViewState, s: FillStep, r: Rect, left: boolean): void {
    const { p } = ink;
    ink.text(String(s.rank), r.x + r.w / 2, r.y + r.h / 2 + 4.5, left ? p.muted : p.cyan, { mono: true, size: 13, align: "center" });
    if (v.run.relevant.has(s.chunk)) ink.fill({ x: r.x + 5, y: r.y + 5, w: 7, h: 7 }, p.lime);
    else if (v.run.outdated.has(s.chunk)) ink.box({ x: r.x + 5, y: r.y + 5, w: 7, h: 7 }, p.coral, [], 1.5);
  }

  private drawRow(ink: Ink, v: ViewState, s: FillStep, r: Rect, left: boolean, down: boolean): void {
    const { p } = ink;
    const { run } = v;
    const x = r.x + 24;
    const room = r.w - 32;
    ink.text(String(s.rank), r.x + 8, r.y + 16, left ? p.muted : p.cyan, { mono: true, size: 13, weight: 500 });
    let at = x;
    if (run.relevant.has(s.chunk)) ink.fill({ x: at, y: r.y + 8, w: 7, h: 7 }, p.lime);
    else if (run.outdated.has(s.chunk)) ink.box({ x: at, y: r.y + 8, w: 7, h: 7 }, p.coral, [], 1.5);
    if (run.relevant.has(s.chunk) || run.outdated.has(s.chunk)) at += 11;
    ink.text(chunkLabel(v.corpus, run.variant, s.chunk), at, r.y + 16, p.text, { size: 12, weight: 600, max: r.w - 60 });
    ink.text(String(s.tokens + s.repeated), r.x + r.w - 8, r.y + 16, p.muted, { mono: true, size: 11, align: "right" });
    const most = Math.max(...this.steps.map((q) => q.tokens + q.repeated), 1);
    const kept = (s.tokens / most) * room;
    const again = (s.repeated / most) * room;
    const source = run.prompt.sources.find((q) => q.chunks.includes(s.chunk));
    const first = s.repeated > 0 && source !== undefined && repeatStarts(source, sentSpan(run, s.chunk));
    const y = r.y + 24;
    ink.tile({ x: x + (first ? again : 0), y, w: kept, h: 8 }, "dots", left ? p.rgba(p.text, 0.55) : p.rgba(p.cyan, 0.85));
    if (again > 0) ink.tile({ x: x + (first ? 0 : kept), y, w: again, h: 8 }, "slash", p.rgba(p.accent, v.terms.has("overlap") ? 1 : 0.8));
    if (r.h < 52) return;
    if (down) {
      const n = source?.n;
      const note = left ? `Left out, ${s.free} free` : s.outcome === "added" ? (s.repeated > 0 ? `[${n}], ${s.repeated} repeated` : `[${n}]`) : `Merged into [${n}]`;
      ink.text(note, x, r.y + 47, left ? p.text : p.cyan, { size: 11, max: room });
    }
    const lines = Math.floor((r.h - HEAD - 4) / LEAD);
    if (lines < 1) return;
    let text = this.texts.get(s.chunk);
    if (!text) {
      const words = slipWords(v.corpus, run, s.chunk, { match: false, skip: 40, headers: false, stacked: true });
      text = layoutSlip(ink, words, room, lines, SIZE);
      this.texts.set(s.chunk, text);
    }
    drawPlaced(ink, text, x, r.y + HEAD, { size: SIZE, lead: LEAD, body: p.rgba(p.text, left ? 0.6 : 0.72), strong: p.rgba(p.text, left ? 0.75 : 0.9) });
  }
}

export function sideTarget(block: Block, at: readonly number[], page: Rect): { x: number; y: number } | null {
  if (at.length === 0 || Math.abs(at[0] - page.x) >= 2 || block.segment.kind !== "source") return null;
  return { x: page.x + page.w + 1, y: at[1] + Math.min(at[3] / 2, 40) };
}
