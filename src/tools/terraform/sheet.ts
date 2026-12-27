import type { Cell, Row } from "./compare.ts";
import { clamp, inOut, mix, out } from "./ease.ts";
import { drawAddress, drawFrames, drawHeads, type Headings } from "./frame-view.ts";
import { layout, marksPitch, nodeX, nodeY, plate, type Layout, type Rect } from "./geometry.ts";
import type { GraphNode } from "./graph.ts";
import { drawEdges, drawNode, IDLE, type NodeLook, type Spot } from "./graph-view.ts";
import { drawParcels, drawPulses, drawRings } from "./motion-view.ts";
import { palette, rgba, type Palette } from "./palette.ts";
import { drawBind, drawCell, drawJoin, marksX, marksY, type Brush } from "./plates.ts";
import type { Scene } from "./scene.ts";
import { showing, type Film, type Slot, type Turn } from "./timeline.ts";

const GLIDE = 440;
const REVEAL = 130;
const FADE = 260;
const BESIDE = 260;
const RING = 800;

interface Hit {
  readonly row: number;
  readonly slot: "config" | "state" | "real" | null;
  readonly mark: number;
}

interface Still {
  readonly scene: Scene;
  readonly turns: readonly Turn[];
  readonly layout: Layout;
}

const SLOTS = ["config", "state", "real"] as const;

export class Sheet {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private colors: Palette;
  private char = 6.6;
  private width = 0;
  private view = 0;
  private scene: Scene | null = null;
  private plan: Layout | null = null;
  private before: Still | null = null;
  private started = -Infinity;
  private film: Film | null = null;
  private filmed = 0;
  private hold: readonly Turn[] = [];
  private headings: Headings | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    this.colors = palette();
  }

  resize(width: number, view: number): void {
    if (width < 2 || view < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = width;
    this.view = view;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(view * dpr);
    this.canvas.style.height = `${view}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.colors = palette();
    this.ctx.font = `400 11px ${this.colors.mono}`;
    this.char = this.ctx.measureText("0".repeat(20)).width / 20;
    this.before = null;
    if (this.scene) this.plan = layout(width, view, this.scene.bands, this.scene.graph);
  }

  get place(): Layout | null {
    return this.plan;
  }

  get height(): number {
    return this.plan?.height ?? 0;
  }

  label(h: Headings): void {
    this.headings = h;
  }

  show(scene: Scene, now: number | null): void {
    if (now !== null && this.scene && this.plan) {
      this.before = { scene: this.scene, turns: this.film ? this.film.turns : this.hold, layout: this.plan };
      this.started = now;
    } else this.before = null;
    this.scene = scene;
    this.film = null;
    this.hold = [];
    if (this.width) this.plan = layout(this.width, this.view, scene.bands, scene.graph);
  }

  play(film: Film, now: number): void {
    this.before = null;
    this.film = film;
    this.filmed = now;
  }

  playing(): boolean {
    return this.film !== null;
  }

  over(now: number): boolean {
    return this.film !== null && now - this.filmed >= this.film.duration + 240;
  }

  time(now: number): number {
    return now - this.filmed;
  }

  busy(now: number): boolean {
    if (this.film) return true;
    return this.before !== null && now - this.started < this.settles();
  }

  gliding(now: number): boolean {
    return this.film !== null || (this.before !== null && now - this.started < GLIDE + 160);
  }

  private settles(): number {
    return GLIDE + (this.scene?.graph.levels ?? 1) * REVEAL + 220;
  }

  private brush(): Brush {
    return { ctx: this.ctx, colors: this.colors, char: this.char };
  }

  hit(x: number, y: number): Hit | null {
    const l = this.plan;
    const s = this.scene;
    if (!l || !s) return null;
    const row = l.rowY.findIndex((top) => y >= top && y < top + l.rowH);
    if (row < 0) return null;
    const r = s.rows[row];
    if (!r) return null;
    for (const slot of SLOTS) {
      const box = plate(l, slot, l.rowY[row] ?? 0, 0);
      if (x < box.x || x > box.x + box.w) continue;
      const cell = r[slot];
      if (!cell?.marks.length) return { row, slot, mark: -1 };
      const step = marksPitch(l, box.w, cell.marks.length);
      const at = Math.round((x - marksX(l, box)) / step);
      const near = Math.abs(y - marksY(l, box)) < 9 && at >= 0 && at < cell.marks.length;
      return { row, slot, mark: near ? at : -1 };
    }
    return { row, slot: null, mark: -1 };
  }

  draw(now: number, scroll: number, chosen: string, lit: ReadonlySet<string>, over: number): void {
    const s = this.scene;
    const l = this.plan;
    if (!s || !l) return;
    const { ctx } = this;
    ctx.clearRect(0, 0, this.width, this.view);
    const t = this.film ? now - this.filmed : Infinity;
    const turns = this.film ? this.film.turns : this.hold;
    const passed = this.before ? now - this.started : Infinity;
    const p = this.before ? out(clamp(passed / GLIDE)) : 1;
    if (this.before && passed > this.settles()) this.before = null;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, l.headH - 1, this.width, this.view);
    ctx.clip();
    ctx.translate(0, -scroll);
    drawFrames(this.brush(), l, s, this.width);
    this.washes(s, l, chosen, lit, over, p);
    if (this.before && p < 1) this.leaving(this.before, s, 1 - clamp(p * 1.6));
    this.rows(s, l, turns, t, p, passed);
    this.graph(s, l, p, passed, t);
    if (this.film) drawParcels(this.brush(), l, s, this.film, t, (row) => this.beside(row, turns, t));
    ctx.restore();
    drawHeads(this.brush(), l, this.headings);
  }

  private washes(s: Scene, l: Layout, chosen: string, lit: ReadonlySet<string>, over: number, p: number): void {
    const { ctx, colors: c } = this;
    s.rows.forEach((r, i) => {
      const on = r.key === chosen || lit.has(r.key);
      if (!on && i !== over) return;
      const y = this.top(s, l, i, p);
      ctx.fillStyle = rgba(c.chosen, on ? 0.12 : 0.06);
      ctx.fillRect(0, y, this.width, l.rowH);
      if (r.key !== chosen) return;
      ctx.fillStyle = rgba(c.chosen, 0.9);
      ctx.fillRect(this.width - 2, y, 2, l.rowH);
    });
  }

  private pairs = new Map<string, number>();
  private pairedFor: Still | null = null;

  private pair(s: Scene): void {
    const b = this.before;
    if (!b || this.pairedFor === b) return;
    this.pairedFor = b;
    this.pairs.clear();
    const taken = new Set<number>();
    const link = (row: Row, test: (o: Row) => boolean): void => {
      if (this.pairs.has(row.key)) return;
      const i = b.scene.rows.findIndex((o, n) => !taken.has(n) && test(o));
      if (i < 0) return;
      taken.add(i);
      this.pairs.set(row.key, i);
    };
    for (const r of s.rows) link(r, (o) => o.key === r.key);
    for (const r of s.rows) if (r.object) link(r, (o) => o.object === r.object);
  }

  private from(s: Scene, key: string): number {
    this.pair(s);
    return this.before ? (this.pairs.get(key) ?? -1) : -1;
  }

  private top(s: Scene, l: Layout, i: number, p: number): number {
    const y = l.rowY[i] ?? 0;
    if (!this.before || p >= 1) return y;
    const at = this.from(s, s.rows[i]?.key ?? "");
    return at < 0 ? y : mix(this.before.layout.rowY[at] ?? y, y, p);
  }

  private leaving(b: Still, s: Scene, alpha: number): void {
    this.pair(s);
    const used = new Set(this.pairs.values());
    b.scene.rows.forEach((r, i) => {
      if (used.has(i)) return;
      for (const slot of SLOTS) {
        const c = showing(r, slot, b.turns, Infinity).cell;
        if (c && !(slot === "real" && s.rows.some((x) => x.object === c.object))) this.cell(b.layout, c, slot, plate(b.layout, slot, b.layout.rowY[i] ?? 0, 0), alpha, r);
      }
    });
  }

  private cell(l: Layout, c: Cell, slot: Slot, r: Rect, alpha: number, row: Row): void {
    if (slot === "side") {
      this.ctx.fillStyle = rgba(this.colors.bg, alpha);
      this.ctx.fillRect(r.x, r.y, r.w, r.h);
    }
    drawCell(this.brush(), l, c, slot === "config" ? 0 : slot === "state" ? 1 : 2, r, alpha, slot === "state" && row.join === "moved" && c.head !== row.address);
  }

  private flight(s: Scene, row: Row, l: Layout, y: number, p: number): Rect | null {
    const b = this.before;
    if (!b || p >= 1 || !row.real?.object) return null;
    const paired = this.from(s, row.key);
    for (let i = 0; i < b.scene.rows.length; i++) {
      const o = b.scene.rows[i]!;
      const side = showing(o, "side", b.turns, Infinity).cell?.object === row.real.object;
      const real = i !== paired && showing(o, "real", b.turns, Infinity).cell?.object === row.real.object;
      if (!side && !real) continue;
      const a = plate(b.layout, side ? "side" : "real", b.layout.rowY[i] ?? 0, side ? 1 : 0);
      const z = plate(l, "real", y, 0);
      return { x: mix(a.x, z.x, p), y: mix(a.y, z.y, p), w: mix(a.w, z.w, p), h: mix(a.h, z.h, p) };
    }
    return null;
  }

  private rows(s: Scene, l: Layout, turns: readonly Turn[], t: number, p: number, passed: number): void {
    const b = this.brush();
    const owners = new Map<string, Rect>();
    s.rows.forEach((r, i) => {
      if (r.real && r.bind !== "read") owners.set(r.object, plate(l, "real", this.top(s, l, i, p), 0));
    });
    s.rows.forEach((r, i) => {
      const y = this.top(s, l, i, p);
      const at = this.from(s, r.key);
      const was = at >= 0 && this.before ? this.before : null;
      const old = was?.scene.rows[at];
      const arriving = this.before && !old ? p : 1;
      const beside = this.beside(r, turns, t);
      const box = { config: plate(l, "config", y, 0), state: plate(l, "state", y, 0), real: plate(l, "real", y, beside) };
      const live = {} as Record<Slot, Cell | null>;
      for (const slot of SLOTS) {
        const seen = showing(r, slot, turns, t);
        live[slot] = seen.cell;
        const fly = slot === "real" ? this.flight(s, r, l, y, p) : null;
        if (fly && r.real) {
          this.cell(l, r.real, slot, fly, 1, r);
          continue;
        }
        const f = clamp((t - seen.since) / FADE);
        const past = old && was ? showing(old, slot, was.turns, Infinity).cell : null;
        const crossing = old && past?.face !== seen.cell?.face;
        if (crossing && past) this.cell(l, past, slot, box[slot], clamp(1 - p * 2), old);
        const same = seen.was?.face === seen.cell?.face;
        const moved = slot === "real" && seen.was !== null && seen.was.object === showing(r, "side", turns, t).cell?.object;
        if (seen.was && f < 1 && !moved && !same) this.cell(l, seen.was, slot, box[slot], clamp(1 - f * 2), r);
        if (seen.cell) this.cell(l, seen.cell, slot, box[slot], (crossing ? clamp(p * 2 - 1) : arriving) * (seen.since > -Infinity && !same ? clamp(f * 2 - 1) : 1), r);
        if (slot === "real" && past && seen.cell && passed < RING) drawRings(b, l, past, seen.cell, box.real, passed / RING);
      }
      const side = showing(r, "side", turns, t);
      const extra = side.cell ?? (beside > 0 ? side.was : null);
      if (extra) this.cell(l, extra, "side", plate(l, "side", y, side.cell ? beside : 1), side.cell ? 1 : beside, r);
      this.links(b, l, r, live, box, turns, t, arriving, owners);
      if (l.narrow) drawAddress(b, l, r, y, arriving, live.state, this.width);
    });
  }

  private links(b: Brush, l: Layout, r: Row, live: Record<Slot, Cell | null>, box: Record<"config" | "state" | "real", Rect>, turns: readonly Turn[], t: number, alpha: number, owners: ReadonlyMap<string, Rect>): void {
    const settled = showing(r, "state", turns, t).since > -Infinity;
    const held = live.state !== null && live.state.look !== "slot";
    const real = live.real !== null && live.real.look !== "slot";
    const same = held && live.state?.object === live.real?.object;
    const join = settled ? (held && r.configured ? "same" : "none") : r.join;
    const bind = settled ? (held && same && r.mode === "managed" ? "same" : r.mode === "data" && held && real ? "read" : "none") : held && r.bind === "same" && !same ? "none" : r.bind;
    drawJoin(b, l, join, box.config, box.state, box.real, alpha);
    const target = bind === "read" && !live.real ? owners.get(r.object) : undefined;
    drawBind(b, l, bind, box.state, target ?? box.real, alpha);
  }

  private beside(r: Row, turns: readonly Turn[], t: number): number {
    const side = showing(r, "side", turns, t);
    if (side.since === -Infinity) return 0;
    const p = inOut(clamp((t - side.since) / BESIDE));
    return side.cell ? p : 1 - p;
  }

  private graph(s: Scene, l: Layout, p: number, passed: number, t: number): void {
    const b = this.brush();
    const index = new Map(s.rows.map((r, i) => [r.key, i]));
    const nodes = new Map<string, GraphNode>(s.graph.nodes.map((n) => [n.key, n]));
    const past = this.before?.scene.graph;
    const old = new Map<string, GraphNode>((past?.nodes ?? []).flatMap((n) => [[n.row, n], [n.key, n]] as const));
    const tied = new Set((past?.edges ?? []).map((e) => `${old.get(e.from)?.row} ${old.get(e.to)?.row}`));
    const spots = new Map<string, Spot>();
    for (const n of s.graph.nodes) {
      const y = nodeY(l, this.top(s, l, index.get(n.row) ?? 0, p));
      const o = p < 1 ? (old.get(n.key) ?? old.get(n.row)) : undefined;
      const x = nodeX(l, n.level);
      spots.set(n.key, { x: o && this.before ? mix(nodeX(this.before.layout, o.level), x, p) : x, y });
    }
    const shown = (level: number): number => clamp((passed - GLIDE * 0.4 - level * REVEAL) / 220);
    drawEdges(b, s.graph, spots, nodes, l.step, l.narrow, (from, to) => (passed === Infinity || tied.has(`${from.row} ${to.row}`) ? 1 : shown(to.level)));
    if (this.film) drawPulses(b, l, this.film, spots, nodes, t);
    const jobs = new Map<string, NodeLook>();
    for (const j of this.film?.jobs ?? []) {
      if (t < j.start && jobs.has(`0|${j.key}`)) continue;
      const progress = clamp((t - j.start) / (j.end - j.start));
      jobs.set(`0|${j.key}`, { progress, done: progress >= 1, failed: j.failed && progress > 0.45 });
    }
    for (const n of s.graph.nodes) {
      const at = spots.get(n.key);
      if (at) drawNode(b, n, at, jobs.get(n.key) ?? IDLE, l.narrow, passed === Infinity || old.has(n.key) || old.has(n.row) ? 1 : shown(n.level));
    }
  }
}
