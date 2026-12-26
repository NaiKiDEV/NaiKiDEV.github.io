import { boundLabel, count, mapTitle } from "./describe.ts";
import { CUSTOMERS, LARGEST_CUSTOMER, type Order } from "./orders.ts";
import { palette, rgba, type Palette } from "./palette.ts";
import { MAX_SHARDS, type Snapshot } from "./session.ts";
import { SUFFIXES } from "./store.ts";

type Mark = "order" | "largest" | "fresh" | "moved" | "read" | "returned";

const MARKS: readonly Mark[] = ["order", "largest", "moved", "fresh", "read", "returned"];

interface Track {
  readonly order: Order;
  readonly mark: Mark;
  readonly under: Mark;
  readonly shard: number;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly via: readonly [number, number] | null;
  readonly delay: number;
  readonly length: number;
}

interface Geometry {
  readonly narrow: boolean;
  readonly stripTop: number;
  readonly stripH: number;
  readonly wireBottom: number;
  readonly lineH: number;
  readonly pileTop: number;
  readonly base: number;
  readonly gap: number;
  readonly colW: number;
}

const TRAVEL = 480;
const SPREAD = 280;
const WIRE = 200;
const REVEAL = 220;

function ease(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function clamp(v: number): number {
  return Math.min(1, Math.max(0, v));
}

export class StageView {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private colors: Palette;
  private width = 0;
  private height = 0;
  private snapshot: Snapshot | null = null;
  private tracks: Track[] = [];
  private cell = 7;
  private perRow = 1;
  private start = 0;
  private settled = 0;
  private requestAt = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D context");
    this.ctx = ctx;
    this.colors = palette();
  }

  resize(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.width = w;
    this.height = h;
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (pw !== this.canvas.width || ph !== this.canvas.height) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.colors = palette();
    if (this.snapshot) this.show(this.snapshot, null);
  }

  private geometry(): Geometry {
    const narrow = this.width < 480;
    const stripTop = narrow ? 31 : 38;
    const stripH = narrow ? 15 : 20;
    const wireBottom = stripTop + stripH + (narrow ? 24 : 46);
    const lineH = narrow ? 13.5 : 15;
    const gap = narrow ? 5 : 12;
    return {
      narrow,
      stripTop,
      stripH,
      wireBottom,
      lineH,
      pileTop: wireBottom + (narrow ? 4 * lineH + 9 : 5 * lineH + 14),
      base: this.height - 2,
      gap,
      colW: (this.width - gap * (MAX_SHARDS - 1)) / MAX_SHARDS,
    };
  }

  private columnX(g: Geometry, shard: number): number {
    return shard * (g.colW + g.gap);
  }

  private cellX(cell: number, cells: number): { x: number; w: number } {
    const w = this.width / cells;
    return { x: cell * w, w };
  }

  private along(s: Snapshot, at: number): number {
    const { store } = s;
    const cell = store.cellAt(at);
    const { x, w } = this.cellX(cell, store.owners.length);
    if (store.placement !== "range") return x + w / 2;
    const last = store.key === "time" ? this.newest(s) + 1 : store.key === "customer" ? CUSTOMERS.length : CUSTOMERS.length * SUFFIXES;
    const from = cell === 0 ? 0 : store.bounds[cell - 1]!;
    const to = store.bounds[cell] ?? last;
    return x + clamp((at - from) / Math.max(1, to - from)) * w;
  }

  private newest(s: Snapshot): number {
    return Math.max(...s.store.shards.map((shard) => shard.all().at(-1)?.time ?? 0));
  }

  private marks(s: Snapshot, o: Order): { mark: Mark; under: Mark } {
    const under: Mark = s.moved.has(o.id) ? "moved" : s.written.has(o.id) ? "fresh" : o.customer === LARGEST_CUSTOMER ? "largest" : "order";
    if (s.outcome?.returned.has(o.id)) return { mark: "returned", under };
    if (s.outcome?.read.has(o.id) && !(s.request?.kind === "transfer" && under === "moved")) return { mark: "read", under };
    return { mark: under, under };
  }

  show(s: Snapshot, now: number | null): void {
    const g = this.geometry();
    const before = new Map<number, readonly [number, number]>();
    if (now !== null) for (const t of this.tracks) before.set(t.order.id, this.at(t, now));
    const changedRequest = this.snapshot?.request !== s.request || this.snapshot?.store.placement !== s.store.placement || this.snapshot?.store.key !== s.store.key;
    this.snapshot = s;
    const inner = g.colW - (g.narrow ? 3 : 6);
    const room = g.base - g.pileTop;
    const most = Math.max(...s.store.shards.map((shard) => shard.size));
    let cell = g.narrow ? 5 : 8;
    while (cell > 2.5 && Math.floor(inner / cell) * Math.floor(room / cell) < most) cell -= 0.25;
    this.cell = cell;
    this.perRow = Math.max(1, Math.floor(inner / cell));

    const tracks: Track[] = [];
    let longest = 0;
    s.store.shards.forEach((shard, i) => {
      const left = this.columnX(g, i) + (g.colW - this.perRow * cell) / 2;
      shard.all().forEach((order, n) => {
        const x1 = left + (n % this.perRow) * cell + cell / 2;
        const y1 = g.base - 2 - Math.floor(n / this.perRow) * cell - cell / 2;
        const from = before.get(order.id);
        const { mark, under } = this.marks(s, order);
        let x0 = x1;
        let y0 = y1;
        let delay = 0;
        let length = 0;
        let via: readonly [number, number] | null = null;
        if (now !== null && from) {
          [x0, y0] = from;
          const travels = Math.abs(x0 - x1) > g.colW * 0.6;
          if (x0 !== x1 || y0 !== y1) {
            length = TRAVEL;
            delay = travels ? (((order.seq * 97) % 101) / 101) * SPREAD : SPREAD * 0.4;
          }
        } else if (now !== null && before.size) {
          const { x, w } = this.cellX(s.store.cellOf(order), s.store.owners.length);
          x0 = x + w / 2;
          y0 = g.stripTop + g.stripH;
          via = [this.columnX(g, i) + g.colW / 2, g.wireBottom];
          length = TRAVEL + 100;
          delay = (((order.seq * 97) % 101) / 101) * SPREAD;
        }
        longest = Math.max(longest, delay + length);
        tracks.push({ order, mark, under, shard: i, x0, y0, x1, y1, via, delay, length });
      });
    });
    this.tracks = tracks;
    if (now === null) {
      this.start = -Infinity;
      this.requestAt = -Infinity;
      this.settled = -Infinity;
      return;
    }
    this.start = now;
    this.requestAt = changedRequest && s.request ? now + longest * 0.6 : -Infinity;
    this.settled = Math.max(now + longest, this.requestAt === -Infinity ? 0 : this.requestAt + WIRE + REVEAL);
  }

  busy(now: number): boolean {
    return now < this.settled;
  }

  private at(t: Track, now: number): readonly [number, number] {
    if (!t.length) return [t.x1, t.y1];
    const p = clamp((now - this.start - t.delay) / t.length);
    if (p >= 1) return [t.x1, t.y1];
    const e = ease(p);
    if (t.via) {
      const [vx, vy] = t.via;
      if (e < 0.35) {
        const u = e / 0.35;
        return [t.x0 + (vx - t.x0) * u, t.y0 + (vy - t.y0) * u];
      }
      const u = (e - 0.35) / 0.65;
      return [vx + (t.x1 - vx) * u, vy + (t.y1 - vy) * u];
    }
    const bow = Math.abs(t.x1 - t.x0) > 20 ? Math.sin(e * Math.PI) * -26 : 0;
    return [t.x0 + (t.x1 - t.x0) * e, t.y0 + (t.y1 - t.y0) * e + bow];
  }

  hit(x: number, y: number): { order: Order; shard: number; x: number; y: number } | null {
    const g = this.geometry();
    if (y < g.pileTop) return null;
    let best: Track | null = null;
    let distance = Math.max(6, this.cell) ** 2;
    for (const t of this.tracks) {
      const d = (t.x1 - x) ** 2 + (t.y1 - y) ** 2;
      if (d < distance) {
        distance = d;
        best = t;
      }
    }
    return best ? { order: best.order, shard: best.shard, x: best.x1, y: best.y1 } : null;
  }

  draw(now: number, focus: ReadonlySet<string>, pointed: number | null): void {
    const s = this.snapshot;
    if (!s || this.width < 2) return;
    const { ctx, colors } = this;
    const g = this.geometry();
    const marksFocused = MARKS.filter((m) => focus.has(m));
    const rowsFocused = marksFocused.length > 0;
    const mapFocused = focus.has("map");
    const last = s.store.owners[s.store.owners.length - 1]!;
    const columnFocus: number[] = [];
    if (focus.has("last")) columnFocus.push(last);
    if (focus.has("asked") && s.outcome) columnFocus.push(...s.outcome.asked);
    if (focus.has("largest-shard")) columnFocus.push(s.largest.indexOf(Math.max(...s.largest)));
    const columns = columnFocus.length > 0;
    const dimMap = rowsFocused || columns || focus.has("shards") || focus.has("even") ? 0.35 : 1;
    const dimColumn = (i: number): number => (mapFocused || (columns && !columnFocus.includes(i)) ? 0.28 : 1);
    const wire = this.requestAt === -Infinity ? 1 : clamp((now - this.requestAt) / WIRE);
    const reveal = this.requestAt === -Infinity ? 1 : clamp((now - this.requestAt - WIRE) / REVEAL);

    ctx.clearRect(0, 0, this.width, this.height);
    ctx.textBaseline = "alphabetic";
    ctx.lineJoin = "round";
    this.drawMap(s, g, dimMap, (c) => (columns && columnFocus.includes(s.store.owners[c]!) ? 1 : dimMap), wire);
    this.drawColumns(s, g, dimColumn, focus, reveal);
    this.drawRows(s, now, dimColumn, marksFocused, reveal);
    this.drawEven(s, g, focus);
    if (pointed !== null) {
      const t = this.tracks.find((k) => k.order.id === pointed);
      if (t) {
        ctx.strokeStyle = colors.text;
        ctx.lineWidth = 1;
        ctx.strokeRect(t.x1 - this.cell / 2 - 1, t.y1 - this.cell / 2 - 1, this.cell + 2, this.cell + 2);
      }
    }
  }

  private drawMap(s: Snapshot, g: Geometry, dim: number, dimCell: (c: number) => number, wire: number): void {
    const { ctx, colors } = this;
    const { store, outcome } = s;
    const cells = store.owners.length;
    const logical = store.placement === "logical";
    const hits = new Set(outcome?.route.cells ?? []);
    const moved = new Set(s.movedCells);
    const top = g.stripTop + 0.5;
    const bottom = g.stripTop + g.stripH;

    const held = store.shards.map(() => 0);
    const place = store.owners.map((o) => held[o]!++);

    ctx.globalAlpha = dim;
    ctx.textAlign = "left";
    ctx.font = `500 ${g.narrow ? 11 : 12}px ${colors.sans}`;
    ctx.fillStyle = colors.text;
    ctx.fillText(mapTitle(store), 0, 11);

    ctx.font = `11px ${store.placement === "range" ? colors.sans : colors.mono}`;
    ctx.fillStyle = colors.muted;
    let free = -1;
    for (let c = 0; c < cells; c++) {
      if (logical && c % 8 !== 0) continue;
      const { x, w } = this.cellX(c, cells);
      const label = store.placement === "range" ? boundLabel(store, c) : String(c);
      const tx = store.placement === "range" ? x : x + w / 2;
      ctx.textAlign = store.placement === "range" || (logical && c === 0) ? "left" : "center";
      const width = ctx.measureText(label).width;
      const lx = logical && c === 0 ? x : tx;
      if (lx < free) continue;
      ctx.fillText(label, lx, g.stripTop - 5);
      free = lx + width + 6;
    }

    for (const pass of ["plain", "moved", "asked"] as const) {
      for (let c = 0; c < cells; c++) {
        const kind = hits.has(c) ? "asked" : moved.has(c) ? "moved" : "plain";
        if (kind !== pass) continue;
        const { x, w } = this.cellX(c, cells);
        const owner = store.owners[c]!;
        ctx.globalAlpha = dimCell(c);
        const x0 = x + w / 2;
        const y0 = bottom;
        const x1 = this.columnX(g, owner) + g.colW * (0.12 + (0.76 * (place[c]! + 0.5)) / held[owner]!);
        const y1 = g.wireBottom;
        const path = (part: number): void => {
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          const mid = (y0 + y1) / 2;
          for (let i = 1; i <= 14; i++) {
            const t = (i / 14) * part;
            const u = 1 - t;
            ctx.lineTo(
              u * u * u * x0 + 3 * u * u * t * x0 + 3 * u * t * t * x1 + t * t * t * x1,
              u * u * u * y0 + 3 * u * u * t * mid + 3 * u * t * t * mid + t * t * t * y1,
            );
          }
          ctx.stroke();
        };
        ctx.lineWidth = 1;
        ctx.strokeStyle = kind === "moved" ? rgba(colors.moved, 0.85) : rgba(colors.text, logical ? 0.2 : 0.35);
        if (kind === "moved") ctx.setLineDash([3, 2]);
        path(1);
        ctx.setLineDash([]);
        if (kind === "asked" && wire > 0) {
          ctx.strokeStyle = colors.request;
          ctx.lineWidth = logical && hits.size > 12 ? 1 : 1.6;
          path(wire);
        }
        if (kind !== "plain") {
          ctx.fillStyle = rgba(kind === "asked" ? colors.request : colors.moved, 0.22);
          ctx.fillRect(x, top, w, g.stripH);
        }
        if (kind === "moved") {
          ctx.strokeStyle = rgba(colors.moved, 0.8);
          ctx.lineWidth = 1;
          ctx.save();
          ctx.beginPath();
          ctx.rect(x, top, w, g.stripH);
          ctx.clip();
          ctx.beginPath();
          for (let hx = x - g.stripH; hx < x + w; hx += 5) {
            ctx.moveTo(hx, bottom);
            ctx.lineTo(hx + g.stripH, top);
          }
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    ctx.globalAlpha = dim;
    ctx.strokeStyle = colors.lineStrong;
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, top, this.width - 1, g.stripH);
    ctx.beginPath();
    for (let c = 1; c < cells; c++) {
      const x = Math.round(this.cellX(c, cells).x) + 0.5;
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
    }
    ctx.stroke();

    ctx.textAlign = "center";
    const wide = this.width / cells;
    if (wide >= 10) {
      ctx.font = `${logical ? 11 : g.narrow ? 11 : 11.5}px ${logical ? colors.mono : colors.sans}`;
      for (let c = 0; c < cells; c++) {
        const { x, w } = this.cellX(c, cells);
        const owner = store.owners[c]! + 1;
        ctx.globalAlpha = dimCell(c);
        ctx.fillStyle = hits.has(c) ? colors.request : moved.has(c) ? colors.moved : logical ? colors.muted : colors.text;
        const text = logical ? String(owner) : `Shard ${owner}`;
        ctx.fillText(text, x + w / 2, top + g.stripH / 2 + 4);
      }
    }

    ctx.globalAlpha = dim;
    if (s.request && store.placement === "range" && store.key !== "split" && outcome && outcome.route.reason !== "none") {
      ctx.fillStyle = colors.request;
      if (s.request.kind === "dates") {
        const a = this.along(s, s.request.from);
        const b = this.along(s, s.request.to);
        ctx.fillRect(a, bottom - 3, Math.max(3, b - a), 3);
      } else if (s.request.kind === "customer") {
        ctx.fillRect(this.along(s, s.request.customer) - 1, bottom - 6, 3, 6);
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawColumns(s: Snapshot, g: Geometry, dim: (i: number) => number, focus: ReadonlySet<string>, reveal: number): void {
    const { ctx, colors } = this;
    const { store, outcome } = s;
    for (let i = 0; i < MAX_SHARDS; i++) {
      const x = Math.round(this.columnX(g, i)) + 0.5;
      const w = Math.min(Math.round(g.colW) - 1, this.width - x - 0.5);
      const top = Math.round(g.wireBottom) + 0.5;
      const h = Math.round(g.base - g.wireBottom);
      if (i >= store.shards.length) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = colors.line;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 4]);
        ctx.strokeRect(x, top, w, h);
        ctx.setLineDash([]);
        continue;
      }
      const shard = store.shards[i]!;
      const asked = outcome?.asked.includes(i) ?? false;
      ctx.globalAlpha = dim(i);
      ctx.strokeStyle = asked ? rgba(colors.request, 0.3 + 0.4 * reveal) : focus.has("shards") ? colors.muted : colors.line;
      ctx.lineWidth = 1;
      ctx.strokeRect(x, top, w, h);
      if (asked) {
        ctx.fillStyle = colors.request;
        ctx.fillRect(x - 0.5, top - 1, w + 1, 2);
      }
      const tx = x + (g.narrow ? 4 : 8);
      let y = top + (g.narrow ? 13 : 16);
      ctx.textAlign = "left";
      ctx.font = `500 ${g.narrow ? 11 : 12}px ${colors.sans}`;
      ctx.fillStyle = asked ? colors.request : colors.text;
      ctx.fillText(`Shard ${i + 1}`, tx, y);
      ctx.font = `11px ${colors.mono}`;
      const line = (mark: Mark, n: number, word: string, tone: string, shown: boolean, dx = 0): number => {
        if (!shown) return 0;
        this.glyph(mark, tx + 3 + dx, y - 3.5, 7);
        ctx.fillStyle = tone;
        const text = g.colW < 100 ? count(n) : `${count(n)} ${word}`;
        ctx.fillText(text, tx + 10 + dx, y);
        return ctx.measureText(text).width + 16;
      };
      y += g.lineH;
      line("order", shard.size, "rows", colors.text, true);
      y += g.lineH;
      line("fresh", shard.written, "new", shard.written ? colors.fresh : colors.muted, true);
      y += g.lineH;
      const read = outcome?.readBy[i] ?? 0;
      const returned = outcome?.returnedBy[i] ?? 0;
      const transfer = s.request?.kind === "transfer";
      const movedIn = s.movedIn[i]!;
      if (s.moved.size > 0 && (!outcome || transfer)) {
        if (transfer && read > 0 && !movedIn) line("read", read, "read", colors.request, asked);
        else line("moved", movedIn, "moved in", movedIn ? colors.moved : colors.muted, transfer ? movedIn > 0 : true);
      } else if (g.narrow) {
        const dx = line("read", read, "read", colors.request, asked && read !== returned);
        line("returned", returned, "returned", colors.request, asked, dx);
      } else {
        line("read", read, "read", colors.request, asked);
        y += g.lineH;
        line("returned", returned, "returned", colors.request, asked);
      }
    }
    ctx.globalAlpha = 1;
  }

  private glyph(mark: Mark, x: number, y: number, size: number): void {
    const { ctx, colors } = this;
    ctx.beginPath();
    this.trace(mark, x, y, size);
    this.paint(mark, colors, size);
  }

  private trace(mark: Mark, x: number, y: number, size: number): void {
    const { ctx } = this;
    const r = size / 2;
    if (mark === "order" || mark === "largest") {
      const radius = mark === "order" ? size * 0.2 : size * 0.36;
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    } else if (mark === "fresh") {
      const a = r * 0.78;
      ctx.moveTo(x - a, y);
      ctx.lineTo(x + a, y);
      ctx.moveTo(x, y - a);
      ctx.lineTo(x, y + a);
    } else if (mark === "moved") {
      const radius = size * 0.3;
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    } else {
      const a = mark === "read" ? r * 0.66 : r * 0.78;
      ctx.rect(x - a, y - a, a * 2, a * 2);
    }
  }

  private paint(mark: Mark, colors: Palette, size: number): void {
    const { ctx } = this;
    if (mark === "order") ctx.fillStyle = rgba(colors.text, 0.62);
    if (mark === "largest") ctx.fillStyle = colors.largest;
    if (mark === "returned") ctx.fillStyle = colors.request;
    if (mark === "order" || mark === "largest" || mark === "returned") {
      ctx.fill();
      return;
    }
    ctx.lineWidth = Math.max(0.8, size * 0.15);
    ctx.strokeStyle = mark === "fresh" ? colors.fresh : mark === "moved" ? colors.moved : colors.request;
    ctx.stroke();
  }

  private drawRows(s: Snapshot, now: number, dim: (i: number) => number, focused: readonly Mark[], reveal: number): void {
    const { ctx, colors } = this;
    const groups = new Map<string, { mark: Mark; alpha: number; tracks: Track[] }>();
    for (const t of this.tracks) {
      const mark = reveal < 1 && (t.mark === "read" || t.mark === "returned") && ((t.order.seq * 37) % 100) / 100 >= reveal ? t.under : t.mark;
      const lit = mark === "read" || mark === "returned";
      let alpha = dim(t.shard);
      if (focused.length) {
        const own = focused.includes(mark) || (focused.includes("largest") && t.order.customer === LARGEST_CUSTOMER) || (focused.includes("read") && mark === "returned");
        if (!own) alpha *= 0.22;
      } else if (s.request && !lit) {
        alpha *= 1 - (mark === "fresh" || mark === "moved" ? 0.2 : 0.55) * reveal;
      }
      const id = `${mark} ${alpha.toFixed(2)}`;
      const group = groups.get(id) ?? { mark, alpha, tracks: [] };
      group.tracks.push(t);
      groups.set(id, group);
    }
    const ordered = [...groups.values()].sort((a, b) => MARKS.indexOf(a.mark) - MARKS.indexOf(b.mark));
    for (const group of ordered) {
      ctx.globalAlpha = group.alpha;
      ctx.beginPath();
      for (const t of group.tracks) {
        const [x, y] = this.at(t, now);
        this.trace(group.mark, x, y, this.cell);
      }
      this.paint(group.mark, colors, this.cell);
    }
    ctx.globalAlpha = 1;
    if (s.request?.kind === "transfer") {
      const t = this.tracks.find((k) => s.moved.has(k.order.id));
      if (t) {
        const [x, y] = this.at(t, now);
        ctx.strokeStyle = colors.moved;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(x, y, this.cell * 0.95, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  private drawEven(s: Snapshot, g: Geometry, focus: ReadonlySet<string>): void {
    const { ctx, colors } = this;
    const share = s.rows / s.store.shards.length;
    const y = Math.round(g.base - 2 - (share / this.perRow) * this.cell) + 0.5;
    const end = this.columnX(g, s.store.shards.length - 1) + g.colW;
    ctx.strokeStyle = focus.has("even") ? colors.text : rgba(colors.text, 0.5);
    ctx.lineWidth = focus.has("even") ? 1.6 : 1;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(end, y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
