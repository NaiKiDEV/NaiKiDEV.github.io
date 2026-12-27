import type { Paint, View } from "./paint.ts";
import { clamp, type Pen, type Rect } from "./pen.ts";
import { conflictsOn } from "./schedule.ts";
import { START, type Bar, type Timeline, type Wall } from "./timeline.ts";

export interface Progress {
  bar(bar: Bar): number;
  wall(wall: Wall): number;
  readonly head: number | null;
}

export interface Reference {
  readonly end: number;
  readonly label: string;
}

const DONE: Progress = { bar: () => 1, wall: () => 1, head: null };

export class TimelineView implements View {
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  timeline: Timeline | null = null;
  domain = 1;
  reference: Reference | null = null;
  progress: Progress = DONE;
  private down = false;
  private along = { from: 0, scale: 1 };
  private across = { from: 0, size: 1 };

  private box(start: number, end: number, core: number, cores = 1, inset = 2): Rect {
    const a = this.along.from + start * this.along.scale;
    const n = (end - start) * this.along.scale;
    const c = this.across.from + core * this.across.size + inset;
    const m = this.across.size * cores - inset * 2;
    return this.down ? { x: c, y: a, w: m, h: n } : { x: a, y: c, w: n, h: m };
  }

  private cut(pen: Pen, at: number, over: number, ...style: [ink: Parameters<Pen["line"]>[4], alpha?: number, width?: number, dash?: readonly number[] | null]): void {
    const a = this.along.from + at * this.along.scale;
    const c0 = this.across.from - over;
    const c1 = this.across.from + this.across.size * (this.timeline?.cores ?? 1);
    if (this.down) pen.line(c0, a, c1, a, ...style);
    else pen.line(a, c0, a, c1, ...style);
  }

  draw(pen: Pen, p: Paint): void {
    const t = this.timeline;
    if (!t) return;
    const { rect } = this;
    this.down = p.narrow;
    const room = p.narrow ? { left: 22, right: 4, top: 18, bottom: 4 } : { left: 52, right: 14, top: 42, bottom: 62 };
    const long = (p.narrow ? rect.h - room.top - room.bottom : rect.w - room.left - room.right) / this.domain;
    const wide = p.narrow ? rect.w - room.left - room.right : rect.h - room.top - room.bottom;
    this.along = { from: p.narrow ? rect.y + room.top : rect.x + room.left, scale: long };
    this.across = { from: p.narrow ? rect.x + room.left : rect.y + room.top, size: p.narrow ? wide / t.cores : Math.min(84, wide / t.cores) };
    this.lanes(pen, p, t);
    for (const w of t.walls) this.wall(pen, p, w);
    const focus = p.shown?.system ?? null;
    for (const b of t.bars) this.bar(pen, p, b, focus !== null && focus !== b.system && conflictsOn(focus, b.system).length > 0);
    this.waits(pen, p, t);
    this.ends(pen, p, t);
    if (this.progress.head !== null) this.cut(pen, this.progress.head, 4, "text", 1, 1.6);
  }

  private lanes(pen: Pen, p: Paint, t: Timeline): void {
    for (let core = 0; core < t.cores; core++) {
      const all = this.box(0, t.end, core);
      if (this.down) pen.text(`Core ${core + 1}`, all.x + all.w / 2, this.rect.y + 11, "muted", 1, "sans", "center");
      else pen.text(`Core ${core + 1}`, this.rect.x, all.y + all.h / 2 + 4, "muted");
      const spans = [...t.bars.filter((b) => b.core === core), ...t.walls].sort((a, b) => a.start - b.start);
      let at = 0;
      for (const s of [...spans, { start: t.end, end: t.end }]) {
        if (s.start > at + 6) {
          const r = this.box(at, s.start, core);
          if (this.down) pen.line(r.x + r.w / 2, r.y + 4, r.x + r.w / 2, r.y + r.h - 3, "muted", 0.8, 1.2, [1, 5]);
          else pen.line(r.x + 4, r.y + r.h / 2, r.x + r.w - 3, r.y + r.h / 2, "muted", 0.8, 1.2, [1, 5]);
        }
        at = Math.max(at, s.end);
      }
    }
    const token = p.tokens.has("batch");
    t.batches.forEach((b, i) => {
      const a0 = this.along.from + b.start * this.along.scale;
      const a1 = this.along.from + b.end * this.along.scale;
      const ink = token ? "pick" : "muted";
      const label = String(b.index + 1);
      if (this.down) {
        pen.line(this.across.from - 6, a0 + 2, this.across.from - 6, a1 - 2, ink, 1, token ? 1.6 : 1);
        pen.text(label, this.rect.x + 2, (a0 + a1) / 2 + 4, ink, 1, "mono");
      } else {
        pen.line(a0 + 2, this.across.from - 5, a1 - 2, this.across.from - 5, ink, 1, token ? 1.8 : 1);
        pen.line(a0 + 2, this.across.from - 5, a0 + 2, this.across.from, ink);
        pen.line(a1 - 2, this.across.from - 5, a1 - 2, this.across.from, ink);
        const long = a1 - a0 > 44;
        pen.text(long ? `Batch ${label}` : label, long ? a0 + 2 : (a0 + a1) / 2, this.across.from - 11, token ? "pick" : "text", 1, token ? "strong" : "sans", long ? "left" : "center");
      }
      if (i > 0 && t.batches[i - 1]!.end === b.start) this.cut(pen, b.start, 0, "strong", 1);
    });
  }

  private bar(pen: Pen, p: Paint, b: Bar, clash: boolean): void {
    const { ctx } = pen;
    const r = this.box(b.start, b.end, b.core, 1, this.down ? 2 : 3);
    const x = r.x + 1;
    const y = r.y + (this.down ? 1 : 0);
    const w = r.w - (this.down ? 0 : 2);
    const h = r.h - (this.down ? 2 : 0);
    const done = clamp(this.progress.bar(b));
    const focus = p.shown?.system === b.system || p.tokens.has(`s:${b.system.name}`) || (p.tokens.has("commands") && Boolean(b.system.commands));
    pen.fill(x, y, w, h, "bg", 0.9);
    if (done > 0) pen.fill(x, y, this.down ? w : w * done, this.down ? h * done : h, "text", focus ? 0.17 : 0.09);
    pen.box(x, y, w, h, focus ? "pick" : clash ? "clash" : "text", focus || clash ? 1 : done > 0 ? 0.75 : 0.4, focus || clash ? 1.7 : 1);
    pen.clip(x, y, w, h);
    const name = b.parts > 1 && !this.down && w > 74 ? `${b.system.name} ${b.part + 1} of ${b.parts}` : b.system.name;
    pen.text(name, x + 5, y + (this.down ? Math.min(12, h - 2) : 14), focus ? "pick" : "text", done > 0 || focus ? 1 : 0.75, "strong");
    const pad = this.down ? 4 : 19;
    const breadth = (this.down ? w - 8 : h - pad - 4);
    const scale = this.along.scale;
    const k = Math.max(1, Math.round(Math.sqrt(breadth / scale)));
    const step = k * scale;
    const side = breadth / k;
    const origin = (this.down ? y : x) + START * scale;
    const lit = Math.max(0, (done * (START + b.rows) - START));
    const size = Math.max(1.1, Math.min(step, side) * 0.55);
    const access = b.system.writes.length ? "write" : b.system.reads.length ? "read" : "text";
    for (let i = 0; i < b.rows; i++) {
      const a = origin + (Math.floor(i / k) + 0.5) * step;
      const c = (this.down ? x + pad : y + pad) + ((i % k) + 0.5) * side;
      ctx.fillStyle = pen.inks.of(i < lit ? (focus ? access : "text") : "muted", i < lit ? 0.95 : 0.5);
      if (this.down) ctx.fillRect(c - size / 2, a - size / 2, size, size);
      else ctx.fillRect(a - size / 2, c - size / 2, size, size);
    }
    pen.unclip();
  }

  private wall(pen: Pen, p: Paint, w: Wall): void {
    const t = this.timeline!;
    const r = this.box(w.start, w.end, 0, t.cores, 0);
    const token = p.tokens.has("sync");
    const ink = token ? "pick" : "text";
    const done = clamp(this.progress.wall(w));
    pen.fill(r.x, r.y, r.w, r.h, ink, token ? 0.22 : 0.13);
    const length = this.down ? r.w : r.h;
    for (const edge of [0, 1]) {
      if (this.down) pen.line(r.x, r.y + edge * r.h, r.x + r.w, r.y + edge * r.h, ink, 1, 1.6);
      else pen.line(r.x + edge * r.w, r.y - 5, r.x + edge * r.w, r.y + r.h + 5, ink, 1, 1.6);
    }
    const per = Math.max(1, Math.floor((this.down ? r.h : r.w) / 9));
    const step = Math.min(11, (length - 6) / Math.max(1, Math.ceil(w.commands / per)));
    for (let i = 0; i < w.commands; i++) {
      const along = 5 + (i % per) * 9;
      const cross = 7 + Math.floor(i / per) * step;
      const x = this.down ? r.x + cross : r.x + along + (r.w - per * 9) / 2;
      const y = this.down ? r.y + along + (r.h - per * 9) / 2 : r.y + cross;
      if (i < done * w.commands) pen.fill(x - 2.5, y - 2.5, 5, 5, ink);
      else pen.box(x - 3, y - 3, 6, 6, ink, 0.9);
    }
    const name = w.last ? "End of frame" : "Sync point";
    const face = token ? "strong" : "sans";
    if (this.down) {
      const y = r.h < 9 ? r.y + r.h + 13 : r.y + r.h / 2 + 4;
      const width = pen.measure(name, face);
      pen.fill(r.x + r.w - width - 9, y - 11, width + 9, 14, "bg");
      pen.text(name, r.x + r.w - 2, y, ink, 1, face, "right");
      return;
    }
    const x = r.x + r.w / 2;
    pen.line(x, this.across.from - 24, x, this.across.from - 7, ink, 0.8);
    pen.text(name, x, this.across.from - 29, ink, 1, face, "center");
  }

  private waits(pen: Pen, p: Paint, t: Timeline): void {
    const focus = p.shown?.system ?? null;
    const ends: number[] = [];
    const base = this.across.from + this.across.size * t.cores;
    for (const w of t.waits) {
      const to = t.bars.find((b) => b.system === w.to && b.start === w.at);
      const from = t.bars.filter((b) => b.system === w.from).reduce((a, b) => (b.end > a.end ? b : a));
      if (!to) continue;
      const mine = focus === w.to || focus === w.from;
      const a = this.box(from.start, from.end, from.core);
      const b = this.box(to.start, to.end, to.core);
      const alpha = focus && !mine ? 0.6 : 1;
      if (this.down) {
        pen.line(a.x + a.w - 10, a.y + a.h, b.x + b.w - 10, b.y, "clash", alpha, 2);
        pen.dot(b.x + b.w - 10, b.y, 3, "clash", alpha);
        continue;
      }
      const x = b.x;
      pen.line(a.x + a.w, a.y + a.h - 8, x, b.y + b.h - 8, "clash", alpha, 2);
      pen.dot(x, b.y + b.h - 8, 3.2, "clash", alpha);
      const words = [`${w.to.name} waits for ${w.from.name}`, w.on.map((c) => c.name).join(", ")] as const;
      const width = Math.max(pen.measure(words[0]), pen.measure(words[1]));
      const lx = Math.min(Math.max(this.rect.x, x - width / 2), this.rect.x + this.rect.w - width);
      let row = ends.findIndex((e) => e + 14 < lx);
      if (row < 0) row = ends.length;
      if (row > 1) continue;
      ends[row] = lx + width;
      const y = base + 16 + row * 30;
      pen.line(x, b.y + b.h - 4, x, y - 10, "clash", alpha * 0.8, 1, [2, 3]);
      pen.text(words[0], lx, y, "clash", alpha);
      pen.text(words[1], lx, y + 14, "text", alpha);
    }
  }

  private ends(pen: Pen, _: Paint, t: Timeline): void {
    const ref = this.reference;
    if (!ref || Math.abs(ref.end - t.end) < 1) return;
    this.cut(pen, ref.end, 0, "muted", 1, 1.2, [4, 3]);
    const a = this.along.from + ref.end * this.along.scale;
    if (this.down) pen.text(ref.label, this.across.from, a - 5, "muted");
    else pen.text(ref.label, Math.min(a, this.rect.x + this.rect.w), this.across.from + this.across.size * t.cores + 16, "muted", 1, "sans", a > this.rect.x + this.rect.w - 60 ? "right" : "center");
  }

  systemAt(x: number, y: number): string | null {
    for (const b of this.timeline?.bars ?? []) {
      const r = this.box(b.start, b.end, b.core);
      if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return b.system.name;
    }
    return null;
  }
}
