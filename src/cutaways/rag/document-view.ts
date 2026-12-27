import { PAD, GAP, docCuts, documentFrame, fitSheets, gapFor, type DocumentFrame, type FittedSheet } from "./document-layout.ts";
import { DocumentSlips } from "./document-slips.ts";
import type { Ink, Rect } from "./ink.ts";
import { drawMiniPage, pagePieces, type Piece } from "./mini-page.ts";
import { Motion, easeInOut, easeOut, lerp } from "./motion.ts";
import { pageStrip } from "./path-layout.ts";
import type { ViewState } from "./scene.ts";
import { blendCuts, placeSlips, type Cut } from "./slips.ts";
import { blendSheets } from "./sheet-blend.ts";
import { SidePanel } from "./side-panel.ts";
import { countTokens } from "./tokens.ts";
import type { Sheet } from "./typeset.ts";
import { zoneAt, type Hit, type ShowMode, type View, type Zone } from "./view.ts";

export class DocumentView implements View {
  private readonly motion = new Motion();
  private side = new SidePanel();
  private past: SidePanel | null = null;
  private readonly ink: Ink;
  private width = 1;
  private height = 1;
  private compact = false;
  private state: ViewState | null = null;
  private frame: DocumentFrame = documentFrame(700, 600, false);
  private fits = new Map<string, FittedSheet[]>();
  private slips: DocumentSlips | null = null;
  private sheet: Sheet | null = null;
  private from: Cut[] = [];
  private cuts: Cut[] = [];
  private gaps: [number, number] = [GAP, GAP];
  private pages: Rect[] = [];
  private pieces: Piece[][] = [];
  private zones: Zone[] = [];
  private variant = "";
  private asked = "";

  constructor(ink: Ink) {
    this.ink = ink;
  }

  resize(width: number, height: number, compact: boolean): void {
    this.width = width;
    this.height = height;
    this.compact = compact;
    this.fits.clear();
    this.asked = "";
    this.slips = null;
    this.frame = documentFrame(width, height, compact);
  }

  extent(): number {
    const { slips } = this;
    if (!this.compact || !slips) return this.height;
    return Math.max(this.height, slips.boxes[slips.boxes.length - 1].bottom + this.frame.page.y + 12);
  }

  focusAt(): number | null {
    const { state: v, slips } = this;
    if (!v || !this.compact || !slips) return null;
    const passage = v.run.question.passages.find((p) => p.doc === slips.doc);
    if (!passage) return 0;
    const { words, lines } = slips.fitted.sheet;
    const word = words.findIndex((w) => w.start >= passage.start);
    const box = slips.boxes.find((b) => b.from <= word && word < b.to);
    return box ? Math.max(0, this.frame.page.y + lines[words[word].line].y + box.shift - this.height * 0.3) : 0;
  }

  busy(now: number): boolean {
    return this.motion.busy(now) || this.side.busy(now);
  }

  hit(x: number, y: number): Hit | null {
    return this.side.hit(x, y) ?? zoneAt(this.zones, x, y);
  }

  anchor(chunk: number): Rect | null {
    const box = this.slips?.boxes[this.slips.chunks.indexOf(chunk)];
    const { page, pad } = this.frame;
    if (!box) return this.compact ? null : this.side.anchor(chunk);
    return { x: page.x - pad, y: page.y + box.top, w: page.w + pad * 2, h: box.bottom - box.top };
  }

  describe(): string {
    const { state: v, slips } = this;
    if (!v || !slips) return "";
    const { chunks, spec } = v.run.variant;
    const kept = v.run.top.filter((r) => chunks[r.chunk].doc === slips.doc).map((r) => `chunk ${chunks[r.chunk].n + 1} at rank ${r.rank}`);
    return `The document ${v.corpus.docs[slips.doc].title} cut into ${slips.chunks.length} chunks, ${spec.label}. Retrieved from it: ${kept.length ? kept.join(", ") : "none"}`;
  }

  private fitted(v: ViewState): FittedSheet {
    const passages = v.run.question.passages.filter((q) => q.doc === v.doc);
    const key = `${v.doc}:${passages.map((q) => q.start).join(",")}`;
    let all = this.fits.get(key);
    if (!all) {
      const { page } = this.frame;
      all = fitSheets(v.corpus, v.doc, page.w, page.h, (size) => this.ink.measure(size), { passages, fixed: this.compact ? 12 : undefined });
      this.fits.set(key, all);
    }
    return all[v.corpus.variants.indexOf(v.run.variant)];
  }

  private sheetAt(slips: DocumentSlips, t: number): Sheet {
    return this.sheet ? blendSheets(this.sheet, slips.fitted.sheet, t) : slips.fitted.sheet;
  }

  private cut(v: ViewState, now: number, mode: ShowMode, newDoc: boolean): void {
    const m = this.motion;
    const fitted = this.fitted(v);
    const next = docCuts(v.corpus, v.run.variant, v.doc, fitted.sheet);
    const moving = mode !== "enter" && !newDoc && this.slips !== null;
    const t = m.value("cut", now, 1);
    const gap = this.compact ? GAP + 2 : gapFor(v.corpus, v.run.variant, v.doc, fitted.sheet, this.frame.page.h);
    this.from = moving ? blendCuts(this.from, this.cuts, t) : [];
    this.gaps = [moving ? lerp(this.gaps[0], this.gaps[1], t) : gap, gap];
    this.cuts = next.cuts;
    this.sheet = moving && this.slips ? this.sheetAt(this.slips, t) : null;
    this.slips = new DocumentSlips(fitted, v.doc, next.chunks, placeSlips(fitted.sheet, next.cuts, { gap, pad: PAD }).boxes, this.frame.pad);
    if (moving) {
      m.set("cut", [1], now, { from: [0], span: 800, ease: easeInOut });
      m.set("lit", [1], now, { from: [0], delay: 620, span: 320, ease: easeOut });
      return;
    }
    m.snap("cut", [1]);
    if (mode === "enter") m.snap("lit", [1]);
    else m.set("lit", [1], now, { from: [0], delay: 160, span: 320, ease: easeOut });
    if (newDoc && mode !== "enter") m.set("page", [1], now, { from: [0], span: 320, ease: easeOut });
    else m.snap("page", [1]);
  }

  show(v: ViewState, now: number, mode: ShowMode): void {
    const m = this.motion;
    const variant = v.run.variant.spec.id;
    const asked = `${v.doc}:${v.run.question.passages.filter((q) => q.doc === v.doc).map((q) => q.start).join(",")}`;
    const newDoc = asked !== this.asked;
    const newCuts = newDoc || variant !== this.variant;
    this.state = v;
    if (newCuts) this.cut(v, now, mode, newDoc);
    const slips = this.slips!;
    const lifted = v.run.top.map((r) => r.chunk);
    slips.chunks.forEach((chunk) => {
      const id = `kept:${variant}:${chunk}`;
      const kept = lifted.includes(chunk) ? 1 : 0;
      if (m.has(id)) m.set(id, [kept], now, { span: 300 });
      else m.snap(id, [kept]);
    });
    this.asked = asked;
    this.variant = variant;
    if (!this.compact) {
      const { strip, side } = this.frame;
      this.pages = pageStrip(v.corpus.docs.map((d) => d.tokens.starts.length), 0, strip.y, this.width - 4, strip.h, 7);
      this.pieces = this.pages.map((page, d) => pagePieces(v, d, page, 1));
      const turns = newCuts && mode !== "enter";
      if (turns) {
        this.past = this.side;
        this.side = new SidePanel();
        m.set("turn", [1], now, { from: [0], delay: 420, span: 160 });
      }
      if (side) this.side.place(side);
      this.side.show(v, now, mode === "enter", turns ? 540 : 0);
    }
    const { page, pad } = this.frame;
    this.zones = [
      ...this.pieces.flatMap((list, d) => list.map((s) => ({ ...s, hit: { chunk: s.chunk, doc: d } }))),
      ...slips.boxes.map((b, i) => ({ x: page.x - pad, y: page.y + b.top, w: page.w + pad * 2 + 60, h: b.bottom - b.top, hit: { chunk: slips.chunks[i], doc: null } })),
    ];
  }

  private drawStrip(ink: Ink, v: ViewState, doc: number): void {
    const { p } = ink;
    const { page, pad } = this.frame;
    this.pages.forEach((at, i) => drawMiniPage(ink, v, i, at, this.pieces[i], { lines: false, gap: 1 }));
    const open = this.pages[doc];
    const y = open.y + open.h + 4;
    ink.box({ x: open.x - 3, y: open.y - 2, w: open.w + 7, h: open.h + 5 }, p.text);
    ink.line(open.x - 2.5, y - 1, page.x - pad + 0.5, page.y - PAD - 1, p.lineStrong);
    ink.line(open.x + open.w + 3.5, y - 1, page.x + page.w + pad - 0.5, page.y - PAD - 1, p.lineStrong);
  }

  touch(v: ViewState): void {
    this.state = v;
    if (!this.compact) this.side.touch(v);
  }

  draw(ink: Ink, now: number): void {
    const { state: v, slips } = this;
    if (!v || !slips) return;
    const { page } = this.frame;
    const m = this.motion;
    if (!this.compact) this.drawStrip(ink, v, slips.doc);
    const t = m.value("cut", now, 1);
    const lit = m.value("lit", now, 1);
    ink.fade(m.value("page", now, 1), () => {
      ink.ctx.save();
      ink.ctx.translate(page.x, page.y);
      if (t < 1) this.moving(slips, t).draw(ink, v, 0, () => 0);
      else slips.draw(ink, v, lit, (chunk) => m.value(`kept:${this.variant}:${chunk}`, now));
      ink.ctx.restore();
    });
    if (t >= 1) ink.fade(lit, () => this.drawLabels(ink, v, slips, now));
    if (this.compact) return;
    const turn = this.past ? m.value("turn", now, 1) : 1;
    const { past } = this;
    if (past && turn < 1) ink.fade(1 - turn, () => past.draw(ink, now));
    else this.past = null;
    ink.fade(turn, () => this.side.draw(ink, now));
  }

  private moving(slips: DocumentSlips, t: number): DocumentSlips {
    const sheet = this.sheetAt(slips, t);
    const { boxes } = placeSlips(sheet, blendCuts(this.from, this.cuts, t), { gap: lerp(this.gaps[0], this.gaps[1], t), pad: PAD });
    return new DocumentSlips({ ...slips.fitted, sheet }, slips.doc, [], boxes, this.frame.pad);
  }

  private drawLabels(ink: Ink, v: ViewState, slips: DocumentSlips, now: number): void {
    const { p } = ink;
    const { page, labels } = this.frame;
    const { chunks } = v.run.variant;
    const ranks = new Map(v.run.top.map((r) => [r.chunk, r.rank]));
    if (this.compact) {
      slips.boxes.forEach((b, i) => {
        const rank = ranks.get(slips.chunks[i]);
        if (rank !== undefined) ink.text(String(rank), this.width - 12, page.y + b.top + 14, p.cyan, { mono: true, size: 13, weight: 500, align: "center" });
      });
      return;
    }
    let floor = -Infinity;
    const spots = slips.boxes.map((b) => {
      const roomy = b.bottom - b.top > 30;
      const y = Math.max(floor, page.y + b.top + 12);
      floor = y + (roomy ? 28 : 14);
      return { y, roomy };
    });
    slips.chunks.forEach((chunk, i) => {
      const row = this.side.rowAt(chunk, now);
      if (row === null) return;
      const { y, roomy } = spots[i];
      const kept = ranks.has(chunk);
      const lit = v.hover === chunk;
      ink.thread(labels + (roomy ? 14 : 76), y - 4, this.side.left - 4, row, false, kept || lit ? p.rgba(p.cyan, lit ? 1 : 0.7) : p.rgba(p.text, 0.28), kept ? 1.4 : 1, 1, kept ? [] : [2, 3]);
    });
    slips.chunks.forEach((chunk, i) => {
      const c = chunks[chunk];
      const { y, roomy } = spots[i];
      const tokens = `${countTokens(v.corpus.docs[c.doc].tokens, c.start, c.end)} tokens`;
      ink.halo(`${c.n + 1}`, labels, y, ranks.has(chunk) ? p.cyan : v.hover === chunk ? p.text : p.muted, { mono: true, size: 12, weight: 500 });
      ink.halo(tokens, labels + (roomy ? 0 : 18), roomy ? y + 14 : y, p.muted, { size: 11 });
    });
  }
}
