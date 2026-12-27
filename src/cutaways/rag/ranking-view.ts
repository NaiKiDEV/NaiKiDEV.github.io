import type { Bm25Index } from "./bm25.ts";
import type { Placed } from "./flow.ts";
import type { Ink, Rect } from "./ink.ts";
import { Motion, easeOut } from "./motion.ts";
import type { ListId } from "./preset.ts";
import { Evidence, NAME } from "./ranking-evidence.ts";
import { columnsOf, cutAfter, slotsOf, sourcesOf, type Column, type Slot } from "./ranking-layout.ts";
import { LIST_LABEL, SCORE_LABEL, chunkLabel, finalList, formatScore, listOf, type ViewState } from "./scene.ts";
import { drawPlaced, layoutSlip, slipWords } from "./slip-text.ts";
import { TAPE_FOOT, TAPE_HEAD, Tape } from "./tape.ts";
import { zoneAt, type Hit, type ShowMode, type View, type Zone } from "./view.ts";

const BAND = 54;
const HEADS = 22;
const SIZE = 11.5;
const LEAD = 14.5;
const SCORE = 48;

interface Cell {
  readonly list: ListId;
  readonly slot: Slot;
  readonly name: string;
  gone: boolean;
  readonly travels: boolean;
}

const flies = (cell: Cell, at: readonly number[]): boolean => cell.travels && !cell.gone && at[3] < 0.999;

export class RankingView implements View {
  private readonly motion = new Motion();
  private readonly tape = new Tape();
  private readonly evidence: Evidence;
  private width = 1;
  private height = 1;
  private compact = false;
  private state: ViewState | null = null;
  private columns: Column[] = [];
  private cells = new Map<string, Cell>();
  private texts = new Map<string, Placed[]>();
  private zones: Zone[] = [];
  private top = 0;
  private rowH = 50;
  private rows = 10;
  private variant = "";

  constructor(indexOf: (chunking: string) => Bm25Index) {
    this.evidence = new Evidence(indexOf);
  }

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
    return this.motion.busy(now) || this.tape.busy(now);
  }

  hit(x: number, y: number): Hit | null {
    const tape = this.compact ? null : this.tape.chunkAt(x, y);
    return tape !== null ? { chunk: tape, doc: null } : zoneAt(this.zones, x, y);
  }

  anchor(chunk: number): Rect | null {
    const v = this.state;
    if (!v) return null;
    const z = this.zones.find((q) => q.hit.chunk === chunk && this.columns.some((c) => c.wide && c.x === q.x));
    return z ? { x: z.x, y: z.y, w: z.w, h: z.h } : null;
  }

  placeOf(list: ListId, chunk: number, now: number): readonly number[] | null {
    const id = `${list}:${chunk}`;
    const cell = this.cells.get(id);
    return cell && !cell.gone ? this.motion.at(id, now) : null;
  }

  describe(): string {
    const v = this.state;
    if (!v) return "";
    return this.columns
      .map((c) => {
        const slots = slotsOf(listOf(v.run, c.list), this.rows, v.run.relevant);
        return `${LIST_LABEL[c.list]}: ${slots.map((s) => `${s.rank} ${chunkLabel(v.corpus, v.run.variant, s.chunk)}`).join(", ")}`;
      })
      .join(". ");
  }

  show(v: ViewState, now: number, mode: ShowMode): void {
    const { run, corpus } = v;
    const m = this.motion;
    const final = finalList(run);
    const variant = run.variant.spec.id;
    const fresh = mode !== "update" || variant !== this.variant;
    const tapeRoom = this.compact ? 0 : TAPE_HEAD + 24 + TAPE_FOOT + 14;
    this.rows = this.compact ? 8 : 10;
    this.top = (this.compact ? 0 : BAND) + HEADS;
    this.rowH = (this.height - this.top - tapeRoom) / this.rows;
    const before = new Map(this.columns.map((c) => [c.list, c]));
    this.columns = columnsOf(v.lists, final, this.width, this.compact);
    this.tape.place({ x: 0, y: this.height - TAPE_FOOT - 25, w: this.width, h: 24 });
    if (fresh) {
      m.clear();
      this.cells.clear();
    }
    this.texts.clear();
    this.evidence.show(v);
    this.zones = [];
    const wanted = new Set<string>();
    this.columns.forEach((c) => {
      const slots = slotsOf(listOf(run, c.list), this.rows, run.relevant);
      const old = before.get(c.list);
      m.set(`wide:${c.list}`, [c.wide ? 1 : 0], now, { span: 420 });
      m.set(`column:${c.list}`, [c.x, c.w, 1], now, old || fresh ? { span: 560 } : { from: [c.x, c.w, 0], delay: 260, span: 300 });
      slots.forEach((slot) => {
        const id = `${c.list}:${slot.chunk}`;
        wanted.add(id);
        const y = this.top + slot.row * this.rowH;
        const to = [c.x, y, c.w, 1];
        const known = this.cells.has(id) && !this.cells.get(id)!.gone;
        let travels = false;
        if (known) m.set(id, to, now, { span: 560 });
        else if (mode === "enter") m.snap(id, to);
        else {
          const start = this.origin(v, c.list, slot, now);
          travels = start !== null;
          m.set(id, to, now, { from: start ?? [c.x, y + 7, c.w, 0], delay: (start ? 160 : old || fresh ? 40 : 440) + slot.row * 38, span: start ? 620 : 300, ease: start ? undefined : easeOut });
        }
        this.cells.set(id, { list: c.list, slot, name: chunkLabel(corpus, run.variant, slot.chunk), gone: false, travels: travels || (known && this.cells.get(id)!.travels) });
        this.zones.push({ x: c.x, y, w: c.w, h: this.rowH, hit: { chunk: slot.chunk, doc: null } });
      });
    });
    for (const [id, cell] of this.cells) {
      if (wanted.has(id)) continue;
      if (cell.gone && m.at(id, now)[3] < 0.02) {
        this.cells.delete(id);
        m.drop(id);
      } else if (!cell.gone) {
        const at = m.at(id, now);
        m.set(id, [at[0], at[1], at[2], 0], now, { span: 200 });
        cell.gone = true;
      }
    }
    this.state = v;
    this.variant = variant;
    if (!this.compact) this.tape.show(v, now, { fresh, ...(mode === "play" ? { delay: 700, step: 60 } : {}) });
  }

  touch(v: ViewState): void {
    this.state = v;
    this.tape.touch(v);
  }

  private origin(v: ViewState, list: ListId, slot: Slot, now: number): number[] | null {
    for (const source of sourcesOf(v.run, list)) {
      const id = `${source}:${slot.chunk}`;
      const cell = this.cells.get(id);
      if (!cell) continue;
      const at = this.motion.at(id, now);
      if (at.length && at[3] > 0.3) return [at[0], at[1], at[2], 0];
    }
    return null;
  }

  private textOf(ink: Ink, v: ViewState, c: Column, slot: Slot): Placed[] {
    const id = `${c.list}:${slot.chunk}`;
    let t = this.texts.get(id);
    if (!t) {
      const words = slipWords(v.corpus, v.run, slot.chunk, { match: c.list === "keyword", skip: 90, headers: v.run.variant.spec.headers, stacked: false });
      const lines = Math.max(1, Math.floor((this.rowH - 20) / LEAD));
      t = layoutSlip(ink, words, c.w - 22 - (this.compact ? 4 : SCORE), lines, SIZE);
      this.texts.set(id, t);
    }
    return t;
  }

  draw(ink: Ink, now: number): void {
    const v = this.state;
    if (!v) return;
    const { p } = ink;
    const m = this.motion;
    const main = this.columns.find((c) => c.wide);
    if (!this.compact && main) this.evidence.band(ink, v, main, this.width);
    const bottom = this.top + this.rows * this.rowH;
    for (const c of this.columns) {
      const at = m.at(`column:${c.list}`, now);
      const lit = v.terms.has(`list:${c.list}`) || v.terms.has("ranking");
      ink.fade(at[2], () => {
        ink.text(LIST_LABEL[c.list], at[0], this.top - 7, lit ? p.cyan : p.text, { size: 12, weight: 600 });
        ink.text(SCORE_LABEL[c.list], at[0] + at[1], this.top - 7, p.muted, { size: 11, align: "right" });
        ink.line(at[0], this.top - 0.5, at[0] + at[1], this.top - 0.5, lit ? p.cyan : p.lineStrong);
        if (lit) ink.box({ x: at[0] - 5, y: this.top - HEADS, w: at[1] + 10, h: this.rows * this.rowH + HEADS + 2 }, p.rgba(p.cyan, 0.8));
      });
    }
    this.drawThreads(ink, v, now, bottom);
    const cells = [...this.cells].map(([id, cell]) => ({ cell, at: m.at(id, now) }));
    for (const over of [false, true]) for (const { cell, at } of cells) if (flies(cell, at) === over) this.drawCell(ink, v, cell, at, m.value(`wide:${cell.list}`, now));
    for (const c of this.columns) {
      const [x, w, shown] = m.at(`column:${c.list}`, now);
      ink.fade(shown, () => this.drawCut(ink, v, c.list, x, w));
    }
    if (main) this.drawUnscored(ink, v, main);
    if (!this.compact) this.tape.draw(ink, now);
  }

  private drawCut(ink: Ink, v: ViewState, list: ListId, x: number, w: number): void {
    const { p } = ink;
    const after = cutAfter(v.run, list);
    if (after === null || after >= this.rows) return;
    const y = this.top + after * this.rowH - 0.5;
    const kept = list === finalList(v.run);
    ink.line(x, y, x + w, y, kept ? p.cyan : p.text, kept ? 1.4 : 1.2, [5, 3]);
    if (!kept) {
      const label = `${after} candidates`;
      ink.fill({ x: x + 18, y: y - 9, w: ink.width(label, { size: 11 }) + 8, h: 13 }, p.bg);
      ink.text(label, x + 22, y + 1.5, p.text, { size: 11 });
    } else if (!this.compact) ink.text(`Top ${after}`, x + w, y - this.rowH + 33, p.cyan, { size: 11, align: "right" });
  }

  private drawUnscored(ink: Ink, v: ViewState, main: Column): void {
    const { run, corpus } = v;
    const base = this.columns.find((c) => c.list !== main.list);
    const shown = listOf(run, main.list);
    if (!run.settings.rerank || !base || shown.length > this.rows - 2) return;
    const missed = slotsOf(listOf(run, base.list), this.rows, run.relevant).find((s) => run.relevant.has(s.chunk) && !shown.some((r) => r.chunk === s.chunk));
    if (!missed) return;
    const { p } = ink;
    const y = this.top + Math.max(shown.length + 0.5, missed.row) * this.rowH;
    ink.thread(base.x + base.w + 2, this.top + missed.row * this.rowH + 11, main.x - 5, y + 16, false, p.lime, 1.5, 1, [2, 3]);
    ink.box({ x: main.x - 4, y, w: main.w + 8, h: 34 }, p.muted, [4, 3]);
    ink.fill({ x: main.x + 22, y: y + 13.5, w: 7, h: 7 }, p.lime);
    ink.text(chunkLabel(corpus, run.variant, missed.chunk), main.x + 33, y + 21, p.text, { size: 12, max: NAME });
    ink.text("Not a candidate", main.x + main.w - 6, y + 21, p.text, { size: 11.5, align: "right" });
  }

  private drawThreads(ink: Ink, v: ViewState, now: number, bottom: number): void {
    const { p } = ink;
    const m = this.motion;
    const top = new Set(v.run.top.map((r) => r.chunk));
    for (let i = 0; i + 1 < this.columns.length; i++) {
      const a = this.columns[i];
      const b = this.columns[i + 1];
      const chunks = new Set([...this.cells.values()].filter((c) => !c.gone && (c.list === a.list || c.list === b.list)).map((c) => c.slot.chunk));
      for (const pass of [0, 1]) {
        for (const chunk of chunks) {
          const relevant = v.run.relevant.has(chunk);
          const strong = top.has(chunk) || relevant || v.hover === chunk;
          if (strong !== (pass === 1)) continue;
          const left = this.placeOf(a.list, chunk, now);
          const right = this.placeOf(b.list, chunk, now);
          const listed = (list: ListId): boolean => listOf(v.run, list).some((r) => r.chunk === chunk);
          if ((!left && !listed(a.list)) || (!right && !listed(b.list))) continue;
          if ((!left || !right) && !strong) continue;
          const la = m.at(`column:${a.list}`, now);
          const x0 = left ? left[0] + left[2] + 2 : la[0] + la[1] + 2;
          const y0 = left ? left[1] + 11 : bottom + 4;
          const x1 = right ? right[0] - 3 : m.at(`column:${b.list}`, now)[0] - 3;
          const y1 = right ? right[1] + 11 : bottom + 4;
          const alpha = Math.min(left ? left[3] : 1, right ? right[3] : 1);
          const color = v.hover === chunk ? p.text : relevant ? p.lime : top.has(chunk) ? p.cyan : p.text;
          ink.thread(x0, y0, x1, y1, false, p.rgba(color, (v.hover === chunk ? 1 : strong ? 0.8 : 0.2) * alpha), v.hover === chunk ? 2.2 : strong ? 1.5 : 1, 1, left && right ? [] : [2, 3]);
        }
      }
    }
  }

  private drawCell(ink: Ink, v: ViewState, cell: Cell, at: readonly number[], wide: number): void {
    if (at.length === 0 || at[3] <= 0.01) return;
    const { p } = ink;
    const { run } = v;
    const { slot } = cell;
    const c = this.columns.find((q) => q.list === cell.list);
    const x = at[0];
    const y = at[1];
    const w = at[2];
    const h = this.rowH;
    const final = finalList(run) === cell.list;
    const kept = run.top.some((r) => r.chunk === slot.chunk);
    const relevant = run.relevant.has(slot.chunk);
    const outdated = run.outdated.has(slot.chunk);
    const after = cutAfter(run, cell.list);
    const fetched = final || after === null || slot.rank <= after;
    const flying = flies(cell, at);
    const near = flying ? Math.max(0, (at[3] - 0.7) / 0.3) : 1;
    ink.fade((flying ? Math.min(1, at[3] * 3) : at[3]) * (fetched ? 1 : 0.62), () => {
      if (flying) {
        const slip = { x: x - 4, y: y + 1, w: Math.min(w + 8, 22 + NAME + (w - 14 - NAME) * near), h: wide > 0.5 ? 20 + (h - 22) * near : h - 2 };
        ink.fill(slip, p.surface);
        ink.box(slip, p.rgba(kept ? p.cyan : p.text, 0.6 * (1 - near)));
      }
      if (v.hover === slot.chunk) ink.fill({ x: x - 4, y: y + 1, w: w + 8, h: h - 2 }, p.rgba(p.text, 0.09));
      else if (final && kept) ink.fill({ x: x - 4, y: y + 1, w: w + 8, h: h - 2 }, p.rgba(p.cyan, (v.terms.has("topk") ? 0.2 : 0.08) * near));
      if (relevant && v.terms.has("relevant")) ink.box({ x: x - 4, y: y + 1, w: w + 8, h: h - 2 }, p.lime);
      if (near >= 1) ink.line(x, y + h - 0.5, x + w, y + h - 0.5, p.line);
      if (slot.rank > this.rows) ink.line(x, y - 0.5, x + w, y - 0.5, p.muted, 1.4, [1.5, 4]);
      ink.text(String(slot.rank), x + 16, y + 15, final && kept ? p.cyan : kept ? p.text : p.muted, { mono: true, size: 12.5, weight: 500, align: "right" });
      const mark = relevant || outdated ? 11 : 0;
      if (relevant) ink.fill({ x: x + 22, y: y + 7.5, w: 7, h: 7 }, p.lime);
      else if (outdated) ink.box({ x: x + 22, y: y + 7.5, w: 7, h: 7 }, p.coral, [], 1.5);
      const score = formatScore(cell.list, slot.score);
      const scoreW = ink.width(score, { mono: true, size: 11.5 });
      ink.text(cell.name, x + 22 + mark, y + 15, kept || final ? p.text : p.rgba(p.text, 0.78), { size: 12, weight: kept ? 600 : 400, max: (wide > 0.5 ? Math.min(NAME, w - 34 - scoreW) : w - 24) - mark });
      const scoreColor = v.terms.has("similarity") && cell.list === "vector" ? p.cyan : kept ? p.text : p.muted;
      if (wide > 0.5 && c?.wide) {
        ink.fade(near, () => ink.text(score, x + w, y + 15, scoreColor, { mono: true, size: 11.5, align: "right" }));
        const parts = this.compact && (cell.list === "fused" || cell.list === "keyword");
        const plot = parts ? { x: x + 22, y: y + 22, w: w - 26, h: 13 } : { x: x + 26 + NAME, y: y + 5, w: w - 26 - NAME - scoreW - 12, h: 13 };
        ink.fade((wide * 2 - 1) * near, () => {
          if (plot.w > 50) this.evidence.draw(ink, v, cell.list, slot, plot);
          if (parts) return;
          ink.clip({ x, y, w: w + 4, h }, () => drawPlaced(ink, this.textOf(ink, v, c, slot), x + 22, y + 20.5, { size: SIZE, lead: LEAD, body: kept ? p.rgba(p.text, 0.84) : p.muted, strong: kept ? p.text : p.rgba(p.text, 0.7) }));
        });
      } else {
        ink.text(score, x + w, y + 32, scoreColor, { mono: true, size: 11.5, align: "right" });
        const plot = { x: x + 22, y: y + 22, w: w - 22 - scoreW - 8, h: 12 };
        if (plot.w > 24) this.evidence.draw(ink, v, cell.list, slot, plot);
      }
    });
  }
}
