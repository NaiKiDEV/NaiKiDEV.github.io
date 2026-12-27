import { axisRange, fitDots, onAxis, type AxisRange, type Stacked } from "./axis-layout.ts";
import type { Placed } from "./flow.ts";
import type { Ink, Rect } from "./ink.ts";
import { cross, dot, overlaps, placeLabels, project, type Box, type MapLabels, type Pt } from "./map-layout.ts";
import { Motion, easeInOut, easeOut, lerp } from "./motion.ts";
import { chunkLabel, type ViewState } from "./scene.ts";
import { drawPlaced, layoutSlip } from "./slip-text.ts";
import type { Hit, ShowMode, View } from "./view.ts";

const HEAD = 20;
const AXIS_X = 12;

interface DocName extends Box {
  readonly doc: number;
}

export class IndexView implements View {
  private readonly motion = new Motion();
  private width = 1;
  private height = 1;
  private compact = false;
  private state: ViewState | null = null;
  private map: Rect = { x: 0, y: HEAD, w: 1, h: 1 };
  private base = 0;
  private pitch = 10;
  private points: Pt[] = [];
  private centres: Pt[] = [];
  private query: Pt = { x: 0, y: 0 };
  private range: AxisRange = { lo: 0, hi: 1, ticks: [] };
  private stacked: Stacked[] = [];
  private labels: MapLabels | null = null;
  private names: DocName[] = [];
  private question: Placed[] = [];
  private variant = "";
  private asked = "";

  resize(width: number, height: number, compact: boolean): void {
    this.width = width;
    this.height = height;
    this.compact = compact;
    this.variant = "";
  }

  extent(): number {
    return this.height;
  }

  busy(now: number): boolean {
    return this.motion.busy(now);
  }

  anchor(chunk: number): Rect | null {
    const q = this.points[chunk];
    return q ? { x: q.x - 6, y: q.y - 6, w: 12, h: 12 } : null;
  }

  hit(x: number, y: number): Hit | null {
    const near = (list: readonly Pt[], reach: number): number | null => {
      let best: number | null = null;
      let low = reach * reach;
      list.forEach((q, i) => {
        const d = (q.x - x) ** 2 + (q.y - y) ** 2;
        if (d < low) {
          low = d;
          best = i;
        }
      });
      return best;
    };
    const chunk = y < this.map.y + this.map.h ? near(this.points, 14) : near(this.stacked.map((s) => this.onStack(s)), 9);
    return chunk === null ? null : { chunk, doc: null };
  }

  describe(): string {
    const v = this.state;
    if (!v) return "";
    const near = v.run.top.map((r) => `${chunkLabel(v.corpus, v.run.variant, r.chunk)} ${v.run.similarity[r.chunk].toFixed(3)}`).join(", ");
    return `${this.points.length} chunk embeddings and the query vector, projected from ${v.corpus.model.dims} dimensions to two. Similarity of the retrieved chunks to the question: ${near}`;
  }

  private onStack(s: Stacked): Pt {
    return { x: s.x, y: this.base - this.pitch * (0.8 + s.level) };
  }

  show(v: ViewState, now: number, mode: ShowMode): void {
    const { run, corpus } = v;
    const m = this.motion;
    const play = mode === "play";
    const fresh = mode !== "update" || run.variant.spec.id !== this.variant;
    const axis = this.compact ? 92 : 126;

    this.map = { x: 0, y: HEAD, w: this.width, h: this.height - HEAD - axis };
    this.base = this.height - 22;
    this.points = run.variant.xy.map((q) => this.onMap(q));
    this.query = this.onMap(run.question);
    this.range = axisRange(run.similarity, 0.1);
    const fitted = fitDots(run.similarity, this.range, AXIS_X, this.width - AXIS_X * 2, this.compact ? 7 : 10, axis - 48);
    this.stacked = fitted.dots;
    this.pitch = fitted.pitch;
    const sums = corpus.docs.map(() => ({ x: 0, y: 0, n: 0 }));
    run.variant.chunks.forEach((c, i) => {
      sums[c.doc].x += this.points[i].x;
      sums[c.doc].y += this.points[i].y;
      sums[c.doc].n++;
    });
    this.centres = sums.map((s) => ({ x: s.x / s.n, y: s.y / s.n }));
    this.labels = null;
    if (fresh) m.clear();
    const changed = fresh || this.asked !== run.question.id;
    const q = [this.query.x, this.query.y, 1];
    if (play) m.set("query", q, now, { from: [this.query.x, this.query.y - 40, 0], delay: 120, span: 420, ease: easeOut });
    else m.set("query", q, now, { span: 620 });
    this.stacked.forEach((s, i) => {
      const at = this.onStack(s);
      if (play) m.set(`dot:${i}`, [at.x, at.y, 1], now, { from: [at.x, this.base - 2, 0], delay: 500 + (1 - (run.similarity[i] - this.range.lo) / (this.range.hi - this.range.lo)) * 500, span: 300, ease: easeOut });
      else m.set(`dot:${i}`, [at.x, at.y, 1], now, { span: 620, ease: easeInOut });
    });
    run.top.forEach((r, i) => {
      const id = `ray:${r.chunk}`;
      if (!fresh && !changed && m.has(id)) return;
      if (play || (!fresh && changed)) m.set(id, [1], now, { from: [0], delay: (play ? 560 : 420) + i * 90, span: 320, ease: easeOut });
      else if (fresh) m.snap(id, [1]);
      else m.set(id, [1], now, { from: [0], delay: i * 40, span: 320, ease: easeOut });
    });
    const kept = new Set(run.top.map((r) => r.chunk));
    if (this.state && !fresh) for (const r of this.state.run.top) if (!kept.has(r.chunk)) m.drop(`ray:${r.chunk}`);
    this.state = v;
    this.variant = run.variant.spec.id;
    this.asked = run.question.id;
  }

  private onMap(q: { x: number; y: number }): Pt {
    const at = project(q, this.map.w - 20, this.map.h - 14);
    return { x: this.map.x + 10 + at.x, y: this.map.y + 8 + at.y };
  }

  private prepare(ink: Ink, v: ViewState): MapLabels {
    if (this.labels) return this.labels;
    const { run, corpus } = v;
    const { map } = this;
    const local = (q: Pt): Pt => ({ x: q.x - map.x, y: q.y - map.y });
    const words = run.question.text.split(" ").map((text) => ({ text, start: -1, end: -1, face: "strong" as const }));
    this.question = layoutSlip(ink, words, this.compact ? 130 : 190, 3, 12.5);
    const width = this.question.reduce((n, w) => Math.max(n, w.x + w.w), 0);
    const lines = this.question[this.question.length - 1].line + 1;
    const top = run.top.map((r) => local(this.points[r.chunk]));
    const others = this.points.filter((_, i) => !run.top.some((r) => r.chunk === i)).map(local);
    const widths = run.top.map((r) => (this.compact ? ink.width(String(r.rank), { mono: true, size: 12 }) : ink.width(`${r.rank}  ${chunkLabel(corpus, run.variant, r.chunk)}  ${run.similarity[r.chunk].toFixed(3)}`, { size: 12, weight: 500 }) + 6));
    this.labels = placeLabels(local(this.query), top, widths, width, others, map.w, map.h, { query: lines * 16, rank: 14, gap: 10 });
    const taken: Box[] = [...this.labels.ranks, this.labels.query, cross(local(this.query))];
    this.names = [];
    corpus.docs.forEach((d, doc) => {
      const c = local(this.centres[doc]);
      const w = ink.width(d.short, { size: 11.5 });
      const h = 13;
      let best: Box | null = null;
      let low = 60;
      for (const away of [7, 20, 34])
        for (const [dx, dy] of [
          [0, 1],
          [0, -1],
          [1, 0],
          [-1, 0],
          [1, 1],
          [-1, -1],
        ]) {
          const b: Box = { x: c.x + dx * away - w / 2 + (dx * w) / 2, y: c.y + dy * away - h / 2, w, h };
          let s = away * 0.3;
          if (b.x < 2 || b.y < 2 || b.x + b.w > map.w - 2 || b.y + b.h > map.h - 2) s += 100;
          for (const t of taken) if (overlaps(b, t, 2)) s += 100;
          for (const q of others) if (overlaps(b, dot(q, 3))) s += 7;
          for (const q of top) if (overlaps(b, dot(q, 5))) s += 40;
          if (s < low) {
            low = s;
            best = b;
          }
        }
      if (!best) return;
      const found: Box = best;
      taken.push(found);
      this.names.push({ ...found, doc });
    });
    return this.labels;
  }

  touch(v: ViewState): void {
    this.state = v;
  }

  draw(ink: Ink, now: number): void {
    const v = this.state;
    if (!v) return;
    const { p, ctx } = ink;
    const { run, corpus, terms } = v;
    const m = this.motion;
    const { map } = this;
    const labels = this.prepare(ink, v);
    const word = terms.has("index") || terms.has("embedding");
    ink.text("Vector index", 0, 10, word ? p.cyan : p.text, { weight: 600 });
    ink.text(`2D projection of ${corpus.model.dims} dimensions`, this.width, 10, p.muted, { size: 11, align: "right" });
    ink.box(map, p.line);

    const top = new Set(run.top.map((r) => r.chunk));
    ctx.strokeStyle = p.rgba(p.text, 0.13);
    ctx.lineWidth = 1;
    ctx.beginPath();
    run.variant.chunks.forEach((c, i) => {
      ctx.moveTo(this.centres[c.doc].x, this.centres[c.doc].y);
      ctx.lineTo(this.points[i].x, this.points[i].y);
    });
    ctx.stroke();
    for (const n of this.names) ink.halo(corpus.docs[n.doc].short, map.x + n.x, map.y + n.y + 10.5, p.muted);
    this.points.forEach((q, i) => {
      if (!top.has(i)) ink.dot(q.x, q.y, word ? 3.6 : 3, p.rgba(p.text, word ? 0.95 : 0.7));
    });

    const q = m.at("query", now);
    for (const r of run.top) {
      const to = this.points[r.chunk];
      const grown = m.value(`ray:${r.chunk}`, now, 1);
      const lit = v.hover === r.chunk || terms.has("similarity") || terms.has("topk");
      ink.line(q[0], q[1], lerp(q[0], to.x, grown), lerp(q[1], to.y, grown), p.rgba(p.cyan, lit ? 1 : 0.75), lit ? 2 : 1.4);
      const at = m.at(`dot:${r.chunk}`, now);
      ink.fade(at[2] * grown, () => ink.thread(to.x, to.y + 6, at[0], at[1] - 5, true, p.rgba(p.cyan, lit ? 0.85 : 0.36), 1, 1, [2, 3]));
    }
    run.top.forEach((r, i) => {
      const to = this.points[r.chunk];
      const b = labels.ranks[i];
      const grown = m.value(`ray:${r.chunk}`, now, 1);
      ink.dot(to.x, to.y, 5, p.cyan);
      ink.fade(grown, () => {
        const x = map.x + b.x;
        const y = map.y + b.y + 11;
        ink.fill({ x: x - 3, y: map.y + b.y - 1, w: b.w + 6, h: b.h + 2 }, p.rgba(p.bg, 0.86));
        ink.halo(String(r.rank), x, y, p.cyan, { mono: true, size: 12, weight: 500 });
        if (this.compact) return;
        const w = ink.width(`${r.rank} `, { mono: true, size: 12 });
        const name = chunkLabel(corpus, run.variant, r.chunk);
        ink.halo(name, x + w, y, p.text, { size: 12, weight: 500 });
        ink.halo(run.similarity[r.chunk].toFixed(3), x + b.w, y, terms.has("similarity") ? p.cyan : p.muted, { mono: true, size: 11, align: "right" });
      });
    });
    for (const i of run.relevant) ink.ring(this.points[i].x, this.points[i].y, 9, p.lime, terms.has("relevant") ? 2.6 : 1.6);
    for (const i of run.outdated) ink.ring(this.points[i].x, this.points[i].y, 9, p.coral, 1.6, [3, 2]);
    ink.fade(q[2], () => {
      const color = terms.has("query") ? p.cyan : p.text;
      ink.line(q[0] - 9, q[1], q[0] + 9, q[1], color, 1.8);
      ink.line(q[0], q[1] - 9, q[0], q[1] + 9, color, 1.8);
      const b = labels.query;
      const x = q[0] - this.query.x + map.x + b.x;
      const y = q[1] - this.query.y + map.y + b.y;
      ink.fill({ x: x - 3, y: y - 1, w: b.w + 6, h: b.h + 2 }, p.rgba(p.bg, 0.86));
      drawPlaced(ink, this.question, x, y, { size: 12.5, lead: 16, body: color, strong: color });
    });
    this.drawAxis(ink, v, top, now);
    if (v.hover !== null && this.points[v.hover]) {
      const at = this.points[v.hover];
      const s = m.at(`dot:${v.hover}`, now);
      ink.ring(at.x, at.y, 8, p.text, 1.2);
      ink.ring(s[0], s[1], 6, p.text, 1.2);
      ink.line(q[0], q[1], at.x, at.y, p.rgba(p.text, 0.6), 1, [3, 3]);
    }
  }

  private drawAxis(ink: Ink, v: ViewState, top: ReadonlySet<number>, now: number): void {
    const { p } = ink;
    const { run } = v;
    const y = this.map.y + this.map.h;
    const word = v.terms.has("similarity");
    ink.halo(this.compact ? "Cosine similarity" : "Cosine similarity to the question", 0, y + 18, word ? p.cyan : p.text, { weight: 600 });
    if (!this.compact) ink.halo(`all ${v.corpus.model.dims} dimensions`, 194, y + 18, p.muted, { size: 11 });
    ink.line(0, this.base, this.width, this.base, p.lineStrong);
    for (const t of this.range.ticks) {
      const x = onAxis(this.range, t, AXIS_X, this.width - AXIS_X * 2);
      ink.line(x, this.base, x, this.base + 4, p.lineStrong);
      ink.text(t.toFixed(1), x, this.base + 16, p.muted, { mono: true, size: 11, align: "center" });
    }
    this.stacked.forEach((_, i) => {
      const s = this.motion.at(`dot:${i}`, now);
      const color = top.has(i) ? p.cyan : p.rgba(p.text, 0.55);
      ink.fade(s[2], () => {
        const r = this.pitch * (top.has(i) ? 0.42 : 0.34);
        ink.dot(s[0], s[1], r, color);
        if (run.relevant.has(i)) ink.ring(s[0], s[1], this.pitch * 0.62, p.lime, 1.6);
        if (run.outdated.has(i)) ink.ring(s[0], s[1], this.pitch * 0.62, p.coral, 1.6, [2, 2]);
      });
    });
  }
}
