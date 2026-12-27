import type { Ink, Rect } from "./ink.ts";
import { Motion, easeInOut, easeOut, lerp, linear, motionSettings } from "./motion.ts";
import type { Run } from "./pipeline.ts";
import type { Prompt } from "./prompt.ts";
import { drawBlock, thinBlock, type Squeeze } from "./prompt-block.ts";
import { fitPrompt, layoutBlock, leadOf, promptBlocks, promptFrame, rulerStep, type Block, type PromptFrame } from "./prompt-layout.ts";
import { PromptSide, sideTarget } from "./prompt-side.ts";
import { chunkLabel, formatTokens, type ViewState } from "./scene.ts";
import { fillSteps, partOf, promptAfter, repeatSeam, sentSpan, type FillStep } from "./steps.ts";
import { zoneAt, type Hit, type ShowMode, type View, type Zone } from "./view.ts";

const TEXT_X = 10;
const TOKENS_W = 34;

interface Filled extends Block {
  readonly prompt: Prompt;
  readonly run: Run;
}

interface Tried {
  readonly chunk: number;
  readonly start: number;
  readonly from: Rect;
  readonly to: Rect;
  readonly line: number;
  readonly tokens: number;
  readonly free: number;
}

const TRY = 1000;
const LAND = 460;
const HOLD = 260;
const CLOSE = 420;

function hump(ms: number): number {
  if (ms < LAND) return easeInOut(ms / LAND);
  return ms < LAND + HOLD ? 1 : 1 - easeInOut(Math.min(1, (ms - LAND - HOLD) / CLOSE));
}

export class PromptView implements View {
  private readonly motion = new Motion();
  private readonly side = new PromptSide();
  private readonly ink: Ink;
  private width = 1;
  private height = 1;
  private compact = false;
  private state: ViewState | null = null;
  private frame: PromptFrame = promptFrame(700, 600, false);
  private steps: FillStep[] = [];
  private shown: Prompt | null = null;
  private done = 0;
  private due: number[] = [];
  private blocks: Filled[] = [];
  private leaving: Filled[] = [];
  private tried: Tried | null = null;
  private words = new Map<string, ReturnType<typeof layoutBlock>>();
  private size = 12;
  private zones: Zone[] = [];
  private landed = 0;
  private repeats = new Map<number, Squeeze>();

  constructor(ink: Ink) {
    this.ink = ink;
  }

  resize(width: number, height: number, compact: boolean): void {
    this.width = width;
    this.height = height;
    this.compact = compact;
    this.frame = promptFrame(width, height, compact);
    this.side.place(this.frame.side, compact);
  }

  extent(): number {
    return this.height;
  }

  busy(now: number): boolean {
    return this.done < this.due.length || this.motion.busy(now) || (this.tried !== null && now < this.tried.start + TRY);
  }

  hit(x: number, y: number): Hit | null {
    return zoneAt(this.zones, x, y);
  }

  anchor(chunk: number): Rect | null {
    return this.blocks.find((b) => b.segment.chunks.includes(chunk))?.rect ?? null;
  }

  describe(): string {
    const v = this.state;
    if (!v) return "";
    const { prompt, variant } = v.run;
    const sources = prompt.sources.map((s) => `${s.n} ${s.chunks.map((c) => chunkLabel(v.corpus, variant, c)).join(" and ")}, ${s.tokens} tokens`).join("; ");
    const left = prompt.leftOut.map((l) => chunkLabel(v.corpus, variant, l.chunk)).join(", ");
    return `The prompt, ${prompt.used} of ${prompt.budget} tokens. Sources: ${sources}. ${left ? `Left out: ${left}` : "Nothing left out"}`;
  }

  show(v: ViewState, now: number, mode: ShowMode): void {
    const m = this.motion;
    const before = this.state;
    const same = before !== null && before.run.variant === v.run.variant && before.run.question === v.run.question;
    this.state = v;
    this.steps = fillSteps(v.corpus, v.run);
    this.words.clear();
    this.tried = null;
    this.repeats.clear();
    this.side.show(this.steps);
    this.size = fitPrompt(v.corpus, v.run, this.frame.page, this.textRoom(), this.compact ? 12 : 14, (size) => this.ink.measure(size));
    if (mode === "enter" || (mode === "update" && !same)) {
      m.clear();
      this.blocks = [];
      this.leaving = [];
    }
    if (mode === "play" && !motionSettings.still) {
      m.clear();
      this.blocks = [];
      this.leaving = [];
      this.shown = null;
      this.landed = 0;
      const step = this.steps.length > 5 ? 300 : 440;
      let at = now + 260;
      this.due = this.steps.map((s) => {
        const start = at;
        at += s.outcome === "left" ? TRY : s.repeated > 0 ? LAND + HOLD + CLOSE : step;
        return start;
      });
      this.done = 0;
      this.apply(promptAfter(v.corpus, v.run, 0), now, null);
      return;
    }
    this.due = [];
    this.done = 0;
    this.landed = this.steps.length;
    this.apply(v.run.prompt, now, null, mode === "update" && same);
  }

  touch(v: ViewState): void {
    this.state = v;
  }

  private textRoom(): number {
    return this.frame.page.w - TEXT_X * 2 - (this.compact ? 0 : TOKENS_W);
  }

  private apply(prompt: Prompt, now: number, step: FillStep | null, moving = false): void {
    const v = this.state!;
    const m = this.motion;
    const next = promptBlocks(v.corpus, v.run, prompt, this.frame.page);
    const fresh = this.blocks.length === 0;
    for (const old of this.blocks) {
      if (next.some((b) => b.id === old.id)) continue;
      const r = this.side.rowOf(old.segment.chunks[0]);
      m.set(old.id, [r.x, r.y, r.w, r.h, 0], now, { span: 420 });
      this.leaving = [...this.leaving.filter((l) => l.id !== old.id), old];
    }
    this.leaving = this.leaving.filter((l) => !next.some((b) => b.id === l.id) && m.at(l.id, now)[4] > 0.01);
    for (const b of next) {
      const { x, y, w, h } = b.rect;
      const to = [x, y, w, h, 1];
      const known = this.blocks.some((o) => o.id === b.id);
      if (known) m.set(b.id, to, now, { span: 420, ease: easeInOut });
      else if (b.segment.kind === "source" && (step !== null || (moving && !fresh))) {
        const r = this.side.rowOf(b.segment.chunks[0]);
        m.set(b.id, to, now, { from: [r.x, r.y, r.w, r.h, 1], span: 460, ease: easeInOut });
      } else if (step === null && this.due.length) m.set(b.id, to, now, { from: [x, y, w, h, 0], span: 240, ease: easeOut });
      else m.snap(b.id, to);
    }
    if (step && step.outcome === "left") {
      const scale = this.frame.page.h / prompt.budget;
      this.tried = { chunk: step.chunk, start: now, from: this.side.rowOf(step.chunk), to: { x: this.frame.page.x, y: this.frame.page.y + this.frame.page.h - step.tokens * scale, w: this.frame.page.w, h: step.tokens * scale }, line: this.frame.page.y + prompt.used * scale, tokens: step.tokens, free: step.free };
    } else if (step) this.land(step, next, now);
    this.blocks = next.map((b) => ({ ...b, prompt, run: v.run }));
    this.shown = prompt;
    this.words.clear();
    this.zones = [
      ...this.steps.map((s, i) => ({ ...this.side.row(i), hit: { chunk: s.chunk, doc: null } })),
      ...next.filter((b) => b.segment.kind === "source").map((b) => ({ ...b.rect, hit: { chunk: b.segment.chunks[0], doc: null } })),
    ];
  }

  private land(step: FillStep, next: readonly Block[], now: number): void {
    const v = this.state!;
    const target = next.find((b) => b.segment.chunks.includes(step.chunk));
    const source = target && step.prompt.sources[target.segment.n - 1];
    if (!target || !source) return;
    const span = sentSpan(v.run, step.chunk);
    if (step.outcome !== "added") {
      const from = this.side.rowOf(step.chunk);
      const [a, b] = partOf(source, span);
      const { x, y, w, h } = target.rect;
      this.motion.set(`join:${step.chunk}`, [x, y + h * a, w, h * (b - a), 0], now, { from: [from.x, from.y, from.w, from.h, 1], span: LAND });
    }
    if (step.repeated > 0) {
      this.repeats.set(step.chunk, { height: (step.repeated / step.prompt.budget) * this.frame.page.h, seam: repeatSeam(source, span), tokens: step.repeated });
      const all = LAND + HOLD + CLOSE;
      this.motion.set(`repeat:${step.chunk}`, [all], now, { from: [0], span: all, ease: linear });
    }
  }

  private squeezeOf(b: Block, now: number): Squeeze | null {
    for (const chunk of b.segment.chunks) {
      const repeat = this.repeats.get(chunk);
      if (!repeat || !this.motion.has(`repeat:${chunk}`)) continue;
      const height = repeat.height * hump(this.motion.value(`repeat:${chunk}`, now));
      if (height > 0.5) return { ...repeat, height };
    }
    return null;
  }

  private advance(now: number): void {
    while (this.done < this.due.length && now >= this.due[this.done]) {
      const step = this.steps[this.done];
      this.apply(step.prompt, now, step);
      this.done++;
      this.landed = this.done;
    }
    if (this.done >= this.due.length && this.due.length) {
      this.due = [];
      this.done = 0;
    }
  }

  draw(ink: Ink, now: number): void {
    this.advance(now);
    const v = this.state;
    const prompt = this.shown;
    if (!v || !prompt) return;
    const { p } = ink;
    const { page } = this.frame;
    const { terms } = v;
    ink.text("Prompt", page.x, 11, terms.has("prompt") ? p.cyan : p.text, { size: 12, weight: 600 });
    const total = this.compact ? `${formatTokens(prompt.used)} of ${formatTokens(prompt.budget)}` : `${formatTokens(prompt.used)} of ${formatTokens(prompt.budget)} tokens`;
    ink.text(total, page.x + page.w, 11, terms.has("budget") || terms.has("tokens") ? p.cyan : p.text, { mono: true, size: 12, align: "right" });
    this.drawRuler(ink, v, prompt);
    const placed: { block: Filled; at: number[]; squeeze: Squeeze | null }[] = this.leaving.map((block) => ({ block, at: [...this.motion.at(block.id, now)], squeeze: null }));
    let push = 0;
    for (const block of this.blocks) {
      const squeeze = this.squeezeOf(block, now);
      const at = [...this.motion.at(block.id, now)];
      at[1] += push;
      at[3] += squeeze?.height ?? 0;
      push += squeeze?.height ?? 0;
      placed.push({ block, at, squeeze });
    }
    const last = placed[placed.length - 1];
    const lead = leadOf(this.size);
    const end = last.at[1] + last.at[3] + (thinBlock(last.block.segment, last.at[3], lead) ? lead + 3 : 0);
    this.drawFree(ink, prompt, end);
    this.side.draw(ink, v, this.landed, this.tried && now < this.tried.start + TRY ? this.tried.chunk : null, (chunk) => {
      const q = placed.slice(this.leaving.length).find((o) => o.block.segment.chunks.includes(chunk));
      return q ? sideTarget(q.block, q.at, page) : null;
    });
    const flying = placed.filter((q) => Math.abs(q.at[0] - page.x) > 2);
    for (const q of [...placed.filter((o) => !flying.includes(o)), ...flying]) this.drawOne(ink, v, q.block, q.at, q.squeeze);
    for (const s of this.steps) {
      const r = this.motion.at(`join:${s.chunk}`, now);
      if (r.length && r[4] > 0.02) this.drawGhost(ink, r, r[4], p.cyan);
    }
    this.drawTried(ink, now);
    const y = page.y + page.h;
    ink.line(page.x - 6, y, page.x + page.w + 6, y, terms.has("budget") ? p.cyan : p.text, 2);
  }

  private drawFree(ink: Ink, prompt: Prompt, end: number): void {
    const { p } = ink;
    const { page } = this.frame;
    const free = page.y + page.h - end;
    if (free <= 3) return;
    ink.tile({ x: page.x + 6, y: end + 5, w: page.w - 12, h: free - 9 }, "dots", p.rgba(p.text, 0.13));
    if (free <= 22) return;
    const label = `${formatTokens(prompt.budget - prompt.used)} free`;
    const w = ink.width(label, { mono: true, size: 11.5 });
    ink.fill({ x: page.x + page.w / 2 - w / 2 - 8, y: end + free / 2 - 9, w: w + 16, h: 18 }, p.bg);
    ink.text(label, page.x + page.w / 2, end + free / 2 + 4, p.muted, { mono: true, size: 11.5, align: "center" });
  }

  private drawGhost(ink: Ink, r: readonly number[], alpha: number, color: string): void {
    const box: Rect = { x: r[0], y: r[1], w: r[2], h: r[3] };
    ink.fade(alpha, () => {
      ink.fill(box, ink.p.rgba(color, 0.2));
      ink.box(box, color);
    });
  }

  private drawTried(ink: Ink, now: number): void {
    const t = this.tried;
    if (!t || now >= t.start + TRY) return;
    const { p } = ink;
    const { page } = this.frame;
    const at = (now - t.start) / TRY;
    const near = at < 0.36 ? easeOut(at / 0.36) : at < 0.68 ? 1 : 1 - easeInOut((at - 0.68) / 0.32);
    const r: Rect = { x: lerp(t.from.x, t.to.x, near), y: lerp(t.from.y, t.to.y, near), w: lerp(t.from.w, t.to.w, near), h: lerp(t.from.h, t.to.h, near) };
    ink.ctx.save();
    ink.ctx.beginPath();
    ink.ctx.rect(0, 0, this.width, this.height);
    ink.ctx.clip();
    ink.fill(r, p.rgba(p.text, 0.14));
    ink.box(r, p.text, [4, 3], 1.4);
    if (near > 0.6) {
      const over = { x: page.x, y: Math.max(r.y, page.y), w: page.w, h: t.line - Math.max(r.y, page.y) };
      ink.fade((near - 0.6) / 0.4, () => {
        ink.tile(over, "slash", p.text);
        ink.line(page.x, t.line, page.x + page.w, t.line, p.text, 1.4);
        const label = `${formatTokens(t.tokens)} tokens, ${formatTokens(t.free)} free`;
        const w = ink.width(label, { size: 12.5, weight: 600 }) + 16;
        const y = (t.line + page.y + page.h) / 2;
        ink.fill({ x: page.x + (page.w - w) / 2, y: y - 11, w, h: 22 }, p.bg);
        ink.text(label, page.x + page.w / 2, y + 4.5, p.text, { size: 12.5, weight: 600, align: "center" });
      });
    }
    ink.ctx.restore();
  }

  private drawRuler(ink: Ink, v: ViewState, prompt: Prompt): void {
    const { p } = ink;
    const { page } = this.frame;
    const step = rulerStep(prompt.budget);
    const long = this.compact ? 4 : 8;
    ink.fill(page, p.rgba(p.text, 0.018));
    ink.line(page.x - 0.5, page.y, page.x - 0.5, page.y + page.h, p.lineStrong);
    ink.line(page.x + page.w + 0.5, page.y, page.x + page.w + 0.5, page.y + page.h, p.lineStrong);
    ink.line(page.x, page.y - 0.5, page.x + page.w, page.y - 0.5, p.lineStrong);
    const lit = v.terms.has("budget") || v.terms.has("tokens");
    for (let n = 0; n <= prompt.budget; n += step / 5) {
      const major = Math.round(n) % step === 0;
      const y = page.y + (n / prompt.budget) * page.h;
      ink.line(page.x - (major ? long : long / 2), y, page.x - 1, y, p.rgba(p.text, major ? 0.55 : 0.25));
      if (major) ink.text(formatTokens(n), page.x - long - 2, Math.min(y + 4, this.height - 3), lit || n === prompt.budget ? (lit ? p.cyan : p.text) : p.muted, { mono: true, size: 11, align: "right" });
    }
  }

  private drawOne(ink: Ink, v: ViewState, b: Filled, at: readonly number[], squeeze: Squeeze | null): void {
    if (at.length < 5 || at[4] <= 0.01) return;
    const { segment: s } = b;
    const source = s.kind === "source";
    const lit = source ? v.terms.has("sources") || (v.terms.has("relevant") && s.answer.length > 0) || (v.hover !== null && s.chunks.includes(v.hover)) : v.terms.has(s.kind);
    const key = `${b.id}:${s.n}:${Math.round(b.rect.h)}`;
    const lead = leadOf(this.size);
    let text = this.words.get(key);
    if (!text) {
      text = layoutBlock(v.corpus, b.run, b.prompt, s, this.textRoom(), b.rect.h, lead, ink.measure(this.size));
      this.words.set(key, text);
    }
    ink.fade(at[4], () => drawBlock(ink, s, { x: at[0], y: at[1], w: at[2], h: at[3] }, text, { lit, size: this.size, lead, inset: TEXT_X, tokens: !this.compact }, squeeze));
  }
}
