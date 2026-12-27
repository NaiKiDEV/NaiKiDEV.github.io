import { drawMiniPage, pagePieces, type Piece } from "./mini-page.ts";
import type { Ink, Rect } from "./ink.ts";
import type { Placed } from "./flow.ts";
import { Motion, easeInOut, easeOut, lerp } from "./motion.ts";
import { placeLabels, project, type MapLabels, type Pt } from "./map-layout.ts";
import { pathLayout, type PathLayout } from "./path-layout.ts";
import { belowCut, chunkLabel, finalList, formatScore, type ViewState } from "./scene.ts";
import { drawPlaced, layoutSlip, slipWords } from "./slip-text.ts";
import { Tape } from "./tape.ts";
import { zoneAt, type Hit, type ShowMode, type View, type Zone } from "./view.ts";

const SIZE = 11.5;
const LEAD = 14;
const RAIN = 1000;

interface Slip {
  readonly chunk: number;
  readonly rank: number;
  readonly score: string;
  readonly name: string;
  readonly kept: boolean;
}

export class PathView implements View {
  private readonly motion = new Motion();
  private readonly tape = new Tape();
  private width = 1;
  private height = 1;
  private compact = false;
  private state: ViewState | null = null;
  private layout: PathLayout | null = null;
  private pieces: Piece[][] = [];
  private points: Pt[] = [];
  private query: Pt = { x: 0, y: 0 };
  private labels: MapLabels | null = null;
  private question: Placed[] = [];
  private questionWidth = 0;
  private slips: Slip[] = [];
  private texts = new Map<number, Placed[]>();
  private zones: Zone[] = [];
  private variant = "";
  private stale = true;

  resize(width: number, height: number, compact: boolean): void {
    this.width = width;
    this.height = height;
    this.compact = compact;
    this.stale = true;
  }

  extent(): number {
    return this.height;
  }

  busy(now: number): boolean {
    return this.motion.busy(now) || this.tape.busy(now);
  }

  hit(x: number, y: number): Hit | null {
    const tape = this.tape.chunkAt(x, y);
    if (tape !== null) return { chunk: tape, doc: null };
    const map = this.layout?.map;
    if (map && y >= map.y && y <= map.y + map.h) {
      let best: number | null = null;
      let near = 100;
      this.points.forEach((q, i) => {
        const d = (q.x - x) ** 2 + (q.y - y) ** 2;
        if (d < near) {
          near = d;
          best = i;
        }
      });
      if (best !== null) return { chunk: best, doc: null };
    }
    return zoneAt(this.zones, x, y);
  }

  anchor(chunk: number): Rect | null {
    const i = this.slips.findIndex((s) => s.chunk === chunk && s.kept);
    return i < 0 || !this.layout ? null : this.layout.slips[i];
  }

  describe(): string {
    const v = this.state;
    if (!v) return "";
    const names = v.run.top.map((r) => `${r.rank} ${chunkLabel(v.corpus, v.run.variant, r.chunk)}`).join(", ");
    return `${v.corpus.docs.length} documents in ${v.run.variant.chunks.length} chunks, the ${v.run.top.length} nearest to the question ${v.run.question.text} are ${names}, and ${v.run.prompt.sources.length} sources fill ${v.run.prompt.used} of ${v.run.prompt.budget} tokens`;
  }

  show(v: ViewState, now: number, mode: ShowMode): void {
    const { run, corpus } = v;
    const m = this.motion;
    const k = run.top.length;
    const variant = `${run.variant.spec.id}`;
    const fresh = mode !== "update" || variant !== this.variant || this.stale;
    const asked = this.state?.run.question !== run.question;
    this.state = v;
    this.variant = variant;
    const layout = pathLayout(this.width, this.height, corpus.docs.map((d) => d.tokens.starts.length), k, this.compact);
    this.layout = layout;
    this.pieces = layout.pages.map((page, d) => pagePieces(v, d, page, this.compact ? 1 : 1.5));
    this.points = run.variant.xy.map((q) => this.onMap(q, layout.map));
    this.query = this.onMap(run.question, layout.map);
    this.labels = null;
    this.stale = false;
    const list = finalList(run);
    const under = belowCut(run);
    const before = new Set(this.slips.map((s) => s.chunk));
    this.slips = [...run.top, ...(under ? [under] : [])].map((r, i) => ({ chunk: r.chunk, rank: r.rank, score: formatScore(list, r.score), name: chunkLabel(corpus, run.variant, r.chunk), kept: i < k }));
    this.texts.clear();
    this.zones = [
      ...this.pieces.flatMap((list2, doc) => list2.map((s) => ({ ...s, hit: { chunk: s.chunk, doc } }))),
      ...this.slips.map((s, i) => ({ ...(s.kept ? layout.slips[i] : layout.slips[k]), hit: { chunk: s.chunk, doc: null } })),
    ];
    this.tape.place(layout.tape);

    const play = mode === "play";
    const t0 = play ? RAIN : 0;
    if (fresh) m.clear();
    if (play) m.set("rain", [1], now, { from: [0], span: RAIN, ease: easeInOut });
    else m.snap("rain", [1]);
    const q = [this.query.x, this.query.y, 1];
    if (play) m.set("query", q, now, { from: [this.query.x, this.query.y - 26, 0], delay: t0, span: 340, ease: easeOut });
    else m.set("query", q, now, { span: 520 });
    this.slips.forEach((s, i) => {
      const r = s.kept ? layout.slips[i] : layout.slips[k];
      const to = [r.x, r.y, r.w, r.h, 1];
      const from = this.points[s.chunk];
      const start = [from.x - 5, from.y - 4, 10, 8, 0];
      const id = `slip:${s.chunk}`;
      const known = !fresh && before.has(s.chunk);
      if (play || (!fresh && !known)) {
        const step = play ? t0 + 260 + i * 85 : i * 45;
        m.set(`ray:${s.chunk}`, [1], now, { from: [0], delay: step, span: 280, ease: easeOut });
        m.set(id, to, now, { from: start, delay: step + 240, span: 480 });
        m.set(`drop:${s.chunk}`, [1], now, { from: [0], delay: play ? t0 + 1050 + i * 75 : step + 640, span: 320, ease: easeInOut });
      } else {
        m.set(id, to, now, { span: 520 });
        if (fresh) {
          m.snap(`ray:${s.chunk}`, [1]);
          m.snap(`drop:${s.chunk}`, [1]);
        } else if (asked) {
          m.set(`ray:${s.chunk}`, [1], now, { from: [0], span: 520 });
          m.set(`drop:${s.chunk}`, [1], now, { from: [0], span: 520 });
        }
      }
    });
    this.tape.show(v, now, play ? { fresh: true, delay: t0 + 1180, step: 75 } : { fresh });
  }

  touch(v: ViewState): void {
    this.state = v;
    this.tape.touch(v);
  }

  private onMap(q: { x: number; y: number }, map: Rect): Pt {
    const at = project(q, map.w, map.h - 6);
    return { x: map.x + at.x, y: map.y + 4 + at.y };
  }

  private prepare(ink: Ink, v: ViewState, layout: PathLayout): MapLabels {
    if (this.labels) return this.labels;
    const local = (q: Pt): Pt => ({ x: q.x - layout.map.x, y: q.y - layout.map.y });
    const words = v.run.question.text.split(" ").map((text) => ({ text, start: -1, end: -1, face: "strong" as const }));
    const measure = ink.measure(12);
    const room = this.compact ? 130 : 178;
    this.question = layoutSlip(ink, words, room, 3, 12);
    this.questionWidth = this.question.reduce((n, w) => Math.max(n, w.x + w.w), 0);
    const lines = this.question[this.question.length - 1].line + 1;
    const top = v.run.top.map((r) => local(this.points[r.chunk]));
    const others = this.points.filter((_, i) => !v.run.top.some((r) => r.chunk === i)).map(local);
    this.labels = placeLabels(local(this.query), top, v.run.top.map((r) => measure(String(r.rank), "mono")), this.questionWidth, others, layout.map.w, layout.map.h, { query: lines * 15, rank: 12, gap: 9 });
    this.slips.forEach((s, i) => {
      const r = s.kept ? layout.slips[i] : layout.slips[layout.slips.length - 1];
      const words2 = slipWords(v.corpus, v.run, s.chunk, { match: false, skip: 40, headers: v.run.variant.spec.headers, stacked: true });
      this.texts.set(s.chunk, layoutSlip(ink, words2, r.w - 14, Math.floor((r.h - 34) / LEAD), SIZE));
    });
    return this.labels;
  }

  draw(ink: Ink, now: number): void {
    const v = this.state;
    const layout = this.layout;
    if (!v || !layout) return;
    const { p } = ink;
    const { run } = v;
    const m = this.motion;
    const labels = this.prepare(ink, v, layout);
    const rain = m.value("rain", now, 1);
    const top = new Set(run.top.map((r) => r.chunk));

    if (layout.names)
      v.corpus.docs.forEach((d, i) => {
        const page = layout.pages[i];
        const upper = i % 2 === 0;
        const lit = run.top.some((r) => run.variant.chunks[r.chunk].doc === i);
        if (upper) ink.line(page.x + page.w / 2, 14, page.x + page.w / 2, page.y - 3, p.rgba(p.text, 0.2));
        ink.text(d.short, Math.max(page.w / 2 + 2, page.x + page.w / 2), upper ? 10 : 25, lit ? p.text : p.muted, { size: 11, align: "center", weight: lit ? 600 : 400 });
      });

    this.drawEmbedding(ink, v, layout, rain, now);
    layout.pages.forEach((page, i) => drawMiniPage(ink, v, i, page, this.pieces[i], { lines: true, gap: 1.5 }));

    const map = layout.map;
    const word = v.terms.has("index") || v.terms.has("embedding");
    ink.halo("Vector index", 0, map.y - 2, word ? p.cyan : p.text, { weight: 600 });
    ink.halo(`2D projection of ${v.corpus.model.dims} dimensions`, this.width, map.y - 2, p.muted, { size: 11, align: "right" });
    this.drawMap(ink, v, layout, labels, now, rain, top);

    const first = layout.slips[0];
    ink.halo("Ranking", 0, first.y - 7, v.terms.has("ranking") || v.terms.has("topk") ? p.cyan : p.text, { weight: 600 });
    ink.halo(`Top ${run.settings.k}`, layout.cut - 8, first.y - 7, p.muted, { size: 11, align: "right" });
    ink.line(layout.cut, first.y - 12, layout.cut, first.y + first.h + 4, p.cyan, 1, [4, 3]);
    for (const s of this.slips) this.drawDrop(ink, v, layout, s, now);
    this.slips.forEach((s) => this.drawSlip(ink, v, s, m.at(`slip:${s.chunk}`, now)));
    this.tape.draw(ink, now);
  }

  private drawEmbedding(ink: Ink, v: ViewState, layout: PathLayout, rain: number, now: number): void {
    const { ctx, p } = ink;
    const strong = v.terms.has("corpus") || v.terms.has("index") || v.terms.has("embedding");
    const chunks = v.run.variant.chunks;
    const top = new Set(v.run.top.map((r) => r.chunk));
    ctx.strokeStyle = p.rgba(strong ? p.cyan : p.text, strong ? 0.3 : 0.13);
    ctx.lineWidth = 1;
    ctx.beginPath();
    const ends: [number, number, number, number, number][] = [];
    chunks.forEach((c, i) => {
      const page = layout.pages[c.doc];
      const count = this.pieces[c.doc].length;
      const x0 = page.x + ((c.n + 0.5) / count) * page.w;
      const y0 = page.y + page.h + 1;
      const to = this.points[i];
      if (top.has(i) || v.hover === i) ends.push([x0, y0, to.x, to.y, i]);
      ctx.moveTo(x0, y0);
      const bend = (to.y - y0) * 0.55;
      ctx.bezierCurveTo(x0, y0 + bend, to.x, to.y - bend, to.x, to.y);
    });
    ink.fade(rain, () => ctx.stroke());
    for (const [x0, y0, x1, y1, i] of ends) {
      const grown = v.hover === i ? 1 : this.motion.value(`ray:${i}`, now, 1);
      if (grown > 0) ink.thread(x0, y0, x1, y1, true, p.rgba(p.cyan, 0.75 * grown), 1.3);
    }
  }

  private drawMap(ink: Ink, v: ViewState, layout: PathLayout, labels: MapLabels, now: number, rain: number, top: ReadonlySet<number>): void {
    const { p } = ink;
    const { run } = v;
    const m = this.motion;
    const bright = v.terms.has("index") || v.terms.has("embedding");
    const count = this.points.length;
    this.points.forEach((q, i) => {
      if (rain >= 1 && top.has(i)) return;
      let { x, y } = q;
      if (rain < 1) {
        const c = run.variant.chunks[i];
        const page = layout.pages[c.doc];
        const t = Math.max(0, Math.min(1, rain * 1.5 - (i / count) * 0.5));
        const x0 = page.x + ((c.n + 0.5) / this.pieces[c.doc].length) * page.w;
        x = lerp(x0, q.x, t * t * (3 - 2 * t));
        y = lerp(page.y + page.h, q.y, t);
      }
      ink.dot(x, y, bright ? 2.8 : 2.1, p.rgba(p.text, bright ? 0.9 : 0.62));
    });
    const q = m.at("query", now);
    const under = this.slips.find((s) => !s.kept);
    for (const s of this.slips) {
      const to = this.points[s.chunk];
      const grown = m.value(`ray:${s.chunk}`, now, 1);
      if (s === under) continue;
      ink.line(q[0], q[1], lerp(q[0], to.x, grown), lerp(q[1], to.y, grown), p.rgba(p.cyan, v.hover === s.chunk || v.terms.has("topk") ? 1 : 0.7), v.hover === s.chunk ? 2 : 1.2);
    }
    run.top.forEach((r, i) => {
      const at = this.points[r.chunk];
      const grown = m.value(`ray:${r.chunk}`, now, 1);
      if (rain >= 1) ink.dot(at.x, at.y, 2.1 + grown * 1.9, grown > 0 ? p.cyan : p.rgba(p.text, 0.62));
      const b = labels.ranks[i];
      ink.fade(grown, () => ink.halo(String(r.rank), layout.map.x + b.x, layout.map.y + b.y + 9.5, p.cyan, { mono: true, size: 12, weight: 500 }));
    });
    if (rain >= 1) for (const i of run.relevant) ink.ring(this.points[i].x, this.points[i].y, v.terms.has("relevant") ? 8 : 7, p.lime, v.terms.has("relevant") ? 2.2 : 1.4);
    if (rain >= 1) for (const i of run.outdated) ink.ring(this.points[i].x, this.points[i].y, 7, p.coral, 1.4, [3, 2]);
    if (v.hover !== null && this.points[v.hover]) ink.ring(this.points[v.hover].x, this.points[v.hover].y, 10, p.text, 1);
    const lit = v.terms.has("query") || v.terms.has("question");
    ink.fade(q[2], () => {
      const color = lit ? p.cyan : p.text;
      ink.line(q[0] - 7, q[1], q[0] + 7, q[1], color, 1.6);
      ink.line(q[0], q[1] - 7, q[0], q[1] + 7, color, 1.6);
      const b = labels.query;
      const x = q[0] - this.query.x + layout.map.x + b.x;
      const y = q[1] - this.query.y + layout.map.y + b.y;
      ink.fill({ x: x - 3, y: y - 1, w: b.w + 6, h: b.h + 2 }, p.rgba(p.bg, 0.86));
      drawPlaced(ink, this.question, x, y, { size: 12, lead: 15, body: color, strong: color });
    });
  }

  private drawDrop(ink: Ink, v: ViewState, layout: PathLayout, s: Slip, now: number): void {
    const { p } = ink;
    const slip = this.motion.at(`slip:${s.chunk}`, now);
    const point = this.points[s.chunk];
    const lit = v.hover === s.chunk;
    const reach = Math.min(1, slip[4] * 1.2);
    ink.thread(point.x, point.y + 5, slip[0] + slip[2] / 2, slip[1], true, s.kept ? p.rgba(p.cyan, (lit ? 1 : 0.62) * reach) : p.rgba(p.text, 0.28 * reach), lit ? 2 : 1.3, 1, s.kept ? [] : [2, 3]);
    if (!s.kept) return;
    const at = this.tape.at(s.chunk);
    const grown = this.motion.value(`drop:${s.chunk}`, now, 1);
    const x0 = slip[0] + slip[2] / 2;
    const y0 = slip[1] + slip[3];
    if (at) ink.thread(x0, y0, at.x + at.w / 2, layout.tape.y, true, p.rgba(p.cyan, lit ? 1 : 0.62), lit ? 2 : 1.3, grown);
    else if (grown > 0.5) {
      ink.line(x0, y0, x0, y0 + 9, p.rgba(p.text, 0.45), 1.2, [2, 2]);
      ink.line(x0 - 3.5, y0 + 9, x0 + 3.5, y0 + 9, p.rgba(p.text, 0.6), 1.2);
    }
  }

  private drawSlip(ink: Ink, v: ViewState, s: Slip, box: readonly number[]): void {
    const { p } = ink;
    const r: Rect = { x: Math.round(box[0]), y: Math.round(box[1]), w: Math.round(box[2]), h: Math.round(box[3]) };
    const relevant = v.run.relevant.has(s.chunk);
    const lit = v.hover === s.chunk || (relevant && v.terms.has("relevant")) || (s.kept && (v.terms.has("topk") || v.terms.has("chunk")));
    const full = this.layout!.slips[0];
    ink.fade(box[4], () => {
      ink.fill(r, p.surface);
      if (s.kept) ink.fill(r, p.rgba(p.cyan, lit ? 0.2 : 0.09));
      ink.box(r, s.kept ? p.rgba(p.cyan, lit ? 1 : 0.6) : lit ? p.text : p.lineStrong, s.kept ? [] : [3, 3]);
      if (r.h < full.h * 0.7) return;
      const color = s.kept ? p.cyan : p.muted;
      ink.text(String(s.rank), r.x + 7, r.y + 15, color, { mono: true, size: 13, weight: 500 });
      if (this.compact) {
        this.drawGreek(ink, v, s, r);
        return;
      }
      const room = r.w - 14;
      if (room > 84) ink.text(s.score, r.x + r.w - 7, r.y + 15, v.terms.has("similarity") ? p.cyan : p.muted, { mono: true, size: 11, align: "right" });
      ink.clip({ x: r.x, y: r.y, w: r.w, h: r.h }, () => {
        ink.text(s.name, r.x + 7 + (room > 118 ? 14 : 0), r.y + (room > 118 ? 15 : 29), p.text, { size: SIZE, weight: 600, max: room > 118 ? room - 56 : room });
        drawPlaced(ink, this.texts.get(s.chunk) ?? [], r.x + 7, r.y + (room > 118 ? 21 : 34), { size: SIZE, lead: LEAD, body: s.kept ? p.rgba(p.text, 0.84) : p.muted, strong: s.kept ? p.text : p.muted });
      });
    });
  }

  private drawGreek(ink: Ink, v: ViewState, s: Slip, r: Rect): void {
    const { p } = ink;
    const words = slipWords(v.corpus, v.run, s.chunk, { match: false, skip: 0, headers: false, stacked: true });
    const total = words.reduce((n, w) => n + w.text.length + 1, 0);
    const lines = Math.floor((r.h - 26) / 4);
    const room = r.w - 12;
    let at = 0;
    for (const w of words) {
      const a = (at / total) * lines;
      at += w.text.length + 1;
      const row = Math.floor(a);
      if (row >= lines) break;
      ink.fill({ x: r.x + 6 + (a - row) * room, y: r.y + 21 + row * 4, w: Math.min(room - (a - row) * room, ((w.text.length + 0.4) / total) * lines * room), h: 1.7 }, w.mark === "answer" ? p.lime : w.mark === "outdated" ? p.coral : p.rgba(p.text, w.face === "strong" ? 0.9 : 0.42));
    }
  }
}
