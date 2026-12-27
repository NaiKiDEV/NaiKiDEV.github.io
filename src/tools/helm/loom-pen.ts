import { HEAD, line, mono, type Frame } from "./draw.ts";
import type { Band } from "./loom-layout.ts";
import type { Hole, OutLine, Sheet, TplLine } from "./origins.ts";
import { rgba } from "./palette.ts";
import type { Tone } from "./tones.ts";

export interface Pane {
  readonly x: number;
  readonly w: number;
}

export interface Panes {
  readonly rail: Pane | null;
  readonly tpl: Pane;
  readonly out: Pane;
  readonly numbers: boolean;
}

const PAD = 6;
const FADE = [0.7, 0.45, 0.2];

interface Run {
  readonly to: number;
  readonly color: string;
}

export class LoomPen {
  private f!: Frame;
  private p!: Panes;
  private sheet!: Sheet;
  private rh = 16;
  private spaces = false;
  private readonly holeTones = new WeakMap<Sheet, Map<Hole, Tone>>();

  begin(f: Frame, p: Panes, sheet: Sheet, rh: number, spaces: boolean): void {
    this.f = f;
    this.p = p;
    this.rh = rh;
    this.spaces = spaces;
    this.sheet = sheet;
  }

  private tonesOf(sheet: Sheet): Map<Hole, Tone> {
    const known = this.holeTones.get(sheet);
    if (known) return known;
    const tones = new Map<Hole, Tone>();
    const entries = new Map(sheet.entries.map((e) => [e.path, e]));
    for (const l of sheet.template) {
      for (const h of l.holes) {
        const used = h.paths.map((q) => entries.get(q)).filter((e) => e !== undefined);
        const first = used.find((e) => !e.missing && e.text !== '""') ?? used[0];
        tones.set(h, h.helpers.length ? "helper" : (first?.tone ?? "text"));
      }
    }
    this.holeTones.set(sheet, tones);
    return tones;
  }

  private quiet(on: boolean): number {
    return this.f.dims && this.f.light && !on ? 0.34 : 1;
  }

  paper(pane: Pane, y: number, h: number): void {
    const { ctx, colors } = this.f;
    ctx.fillStyle = rgba(colors.surface, 0.72);
    ctx.fillRect(pane.x, y, pane.w, h);
    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(pane.x) + 0.5, Math.round(y) - 0.5, pane.w - 1, h + 1);
  }

  blank(pane: Pane, y: number, rows: number): void {
    const { ctx, colors } = this.f;
    ctx.fillStyle = colors.bg;
    ctx.fillRect(pane.x - 1, y - 1, pane.w + 2, rows * this.rh + 1);
    ctx.strokeStyle = colors.line;
    line(ctx, pane.x, Math.round(y + rows * this.rh) - 0.5, pane.x + pane.w, Math.round(y + rows * this.rh) - 0.5);
  }

  band(b: Band, tone: Tone, ty: number, y0: number, y1: number, on: number): void {
    const { ctx, colors, light } = this.f;
    const { tpl, out } = this.p;
    const x0 = tpl.x + tpl.w;
    const lit = light?.tpl.has(b.tpl) ?? false;
    const color = colors.tones[tone];
    const empty = b.to === b.from;
    const state = this.sheet.template[b.tpl - 1]?.state;
    if (y1 > y0 + 0.5) {
      ctx.fillStyle = rgba(colors.surface, this.sheet.returned ? 0.9 : 0.5);
      ctx.fillRect(out.x, y0 - 0.5, out.w, y1 - y0 + 0.5);
      ctx.strokeStyle = colors.strong;
      line(ctx, out.x + 0.5, y0, out.x + 0.5, y1);
      line(ctx, out.x + out.w - 0.5, y0, out.x + out.w - 0.5, y1);
    }
    if (!b.tpl || (empty && (state === "unreached" || state === "skipped") && y1 - y0 < 1)) return;
    const plain = tone === "text" && !empty;
    const end = empty && y1 - y0 < 1 ? x0 + (out.x - x0) * 0.5 : out.x;
    ctx.globalAlpha = this.quiet(lit) * (empty ? 0.8 : on);
    ctx.beginPath();
    ctx.moveTo(x0, ty + 0.5);
    ctx.lineTo(end, y0 + 0.5);
    ctx.lineTo(end, y1 - 0.5);
    ctx.lineTo(x0, ty + this.rh - 0.5);
    ctx.closePath();
    ctx.fillStyle = lit ? rgba(colors.point, 0.24) : plain || empty ? rgba(colors.text, 0.045) : rgba(color, 0.17);
    ctx.fill();
    if (!plain) {
      ctx.strokeStyle = lit ? colors.point : empty ? rgba(colors.muted, 0.35) : rgba(color, 0.55);
      line(ctx, x0, ty + 0.5, end, y0 + 0.5);
      line(ctx, x0, ty + this.rh - 0.5, end, y1 - 0.5);
    }
    ctx.globalAlpha = 1;
  }

  template(b: Band, y: number): void {
    const { ctx, colors, cw, light } = this.f;
    const { tpl, out, numbers } = this.p;
    const l = this.sheet.template[b.tpl - 1];
    if (!l) return;
    const tones = this.tonesOf(this.sheet);
    const lit = light?.tpl.has(b.tpl) ?? false;
    const base = y + this.rh / 2 + 4;
    const off = l.state === "skipped" || l.state === "unreached";
    const alpha = this.quiet(lit) * (off ? 0.42 : b.again ? 0.5 : 1);
    if (lit) {
      ctx.fillStyle = rgba(colors.point, 0.12);
      ctx.fillRect(numbers ? 0 : tpl.x + 1, y, tpl.w - 1, this.rh);
    }
    ctx.globalAlpha = alpha;
    ctx.font = mono(colors);
    if (numbers) {
      const n = String(b.tpl);
      ctx.fillStyle = lit ? colors.point : colors.muted;
      ctx.fillText(n, tpl.w - 4 - n.length * cw, base);
      if (b.to > b.from || !l.text.trim()) {
        ctx.globalAlpha = 1;
        return;
      }
      ctx.globalAlpha = alpha * 0.75;
    }
    const x = (numbers ? out.x : tpl.x) + PAD;
    const room = Math.floor(((numbers ? out.w : tpl.w) - PAD) / cw);
    const runs: Run[] = l.holes.flatMap((h) => {
      const tone = tones.get(h) ?? "text";
      return [
        { to: h.from, color: colors.muted },
        { to: h.to, color: l.state === "stopped" ? colors.error : tone === "text" ? colors.text : colors.tones[tone] },
      ];
    });
    this.write(l.text, [...runs, { to: l.text.length, color: colors.muted }], x, base, room);
    if (l.state === "skipped") {
      ctx.strokeStyle = rgba(colors.text, 0.6);
      const lead = l.text.length - l.text.trimStart().length;
      line(ctx, x + lead * cw, Math.round(y + this.rh / 2) + 0.5, x + Math.min(l.text.length, room) * cw, Math.round(y + this.rh / 2) + 0.5);
    }
    if (this.spaces && !numbers) this.tplSpaces(l, x, y, room);
    ctx.globalAlpha = 1;
  }

  private write(text: string, runs: readonly Run[], x: number, base: number, room: number): void {
    const { ctx, cw } = this.f;
    const alpha = ctx.globalAlpha;
    const solid = text.length > room ? room - FADE.length : text.length;
    let at = 0;
    for (const { to, color } of runs) {
      const end = Math.min(to, solid);
      ctx.fillStyle = color;
      if (end > at && text.slice(at, end).trim()) ctx.fillText(text.slice(at, end), x + at * cw, base);
      for (let c = Math.max(at, solid); c < Math.min(to, room); c++) {
        ctx.globalAlpha = alpha * (FADE[c - solid] ?? 0);
        ctx.fillText(text[c] ?? "", x + c * cw, base);
      }
      ctx.globalAlpha = alpha;
      at = Math.max(at, to);
    }
  }

  private tplSpaces(l: TplLine, x: number, y: number, room: number): void {
    const { ctx, colors, cw } = this.f;
    const lead = l.text.length - l.text.trimStart().length;
    const mid = y + this.rh / 2;
    const eaten = (c: number): boolean => l.eaten.some(([a, z]) => c >= a && c < z);
    for (let c = 0; c < Math.min(lead, room); c++) {
      ctx.fillStyle = rgba(colors.text, 0.6);
      ctx.fillRect(x + c * cw + cw / 2 - 0.75, mid - 0.75, 1.5, 1.5);
      if (eaten(c)) {
        ctx.strokeStyle = colors.tones.helper;
        line(ctx, x + c * cw + 1.2, mid + 3, x + c * cw + cw - 1.2, mid - 3);
      }
    }
    if (l.joined && l.text.length < room) {
      const e = x + l.text.length * cw + 3;
      ctx.strokeStyle = rgba(colors.text, 0.6);
      ctx.beginPath();
      ctx.moveTo(e + 6, mid - 3.5);
      ctx.lineTo(e + 6, mid + 1);
      ctx.lineTo(e, mid + 1);
      ctx.moveTo(e + 2.5, mid - 1.5);
      ctx.lineTo(e, mid + 1);
      ctx.lineTo(e + 2.5, mid + 3.5);
      ctx.stroke();
      ctx.strokeStyle = colors.tones.helper;
      line(ctx, e - 1, mid + 5, e + 8, mid - 5);
    }
  }

  output(l: OutLine, index: number, y: number, alpha: number, shift: number): void {
    const { ctx, colors, cw, light } = this.f;
    const { out } = this.p;
    if (y + this.rh < 0 || y > this.f.height) return;
    const lit = light?.out.has(index) ?? false;
    const base = y + this.rh / 2 + 4;
    if (lit) {
      ctx.fillStyle = rgba(colors.point, 0.12);
      ctx.fillRect(out.x + 1, y, out.w - 2, this.rh);
    }
    ctx.globalAlpha = alpha * this.quiet(lit) * (this.sheet.returned ? 1 : 0.55);
    ctx.font = mono(colors);
    const x = out.x + PAD + shift * cw;
    const room = Math.floor((out.w - PAD) / cw - shift);
    const runs: Run[] = l.pieces.flatMap((p) => [
      { to: p.from, color: colors.muted },
      { to: p.to, color: colors.tones[p.tone] },
    ]);
    this.write(l.text, [...runs, { to: l.text.length, color: l.tpl ? colors.muted : rgba(colors.muted, 0.7) }], x, base, room);
    if (this.spaces) this.outSpaces(l, out.x + PAD, y, shift, room);
    ctx.globalAlpha = 1;
  }

  private outSpaces(l: OutLine, x: number, y: number, shift: number, room: number): void {
    const { ctx, colors, cw } = this.f;
    const lead = l.text.length - l.text.trimStart().length;
    const mid = Math.round(y + this.rh / 2);
    for (let c = 0; c < Math.min(lead + Math.round(shift), room); c++) {
      const cx = x + c * cw + cw / 2;
      if (c >= l.own && c < l.own + l.pad) {
        ctx.fillStyle = colors.tones.file2;
        ctx.fillRect(cx - 2, mid - 2, 4, 4);
      } else {
        ctx.fillStyle = rgba(colors.text, 0.6);
        ctx.fillRect(cx - 0.75, mid - 0.75, 1.5, 1.5);
      }
    }
  }

  ruler(): void {
    const { ctx, colors, cw, height } = this.f;
    const { out } = this.p;
    ctx.save();
    ctx.beginPath();
    ctx.rect(out.x, HEAD, out.w, height - HEAD);
    ctx.clip();
    ctx.fillStyle = rgba(colors.text, 0.055);
    for (let c = 0; c * cw < Math.min(out.w - PAD, 30 * cw); c += 2) ctx.fillRect(Math.round(out.x + PAD + c * cw), HEAD, 1, height - HEAD);
    ctx.restore();
  }

  brackets(tplRow: (i: number) => number, top: (row: number) => number): void {
    if (this.p.numbers) return;
    const { ctx, colors, cw } = this.f;
    for (const b of this.sheet.brackets) {
      const first = this.sheet.template[b.from - 1];
      if (!first) continue;
      const col = first.text.length - first.text.trimStart().length;
      const x = Math.round(this.p.tpl.x + PAD + col * cw - 5) + 0.5;
      const y0 = Math.round(top(tplRow(b.from - 1)) + this.rh / 2) + 0.5;
      const y1 = Math.round(top(tplRow(b.to - 1)) + this.rh / 2) + 0.5;
      ctx.strokeStyle = b.off ? colors.muted : rgba(colors.muted, 0.55);
      if (b.off) ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(x + 4, y0);
      ctx.lineTo(x, y0);
      ctx.lineTo(x, y1);
      ctx.lineTo(x + 4, y1);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  problem(y: number, a: number): void {
    const { ctx, colors } = this.f;
    const { out } = this.p;
    ctx.globalAlpha = a;
    ctx.fillStyle = rgba(colors.error, 0.16);
    ctx.fillRect(out.x + 1, y, out.w - 2, this.rh);
    ctx.fillStyle = colors.error;
    ctx.fillRect(out.x, y + this.rh - 1, out.w, 1);
    ctx.fillRect(out.x - 7, y, 3, this.rh);
    ctx.globalAlpha = 1;
  }

  stop(y: number, p: number): void {
    const { ctx, colors } = this.f;
    const x0 = this.p.numbers ? 0 : this.p.tpl.x - 6;
    const x1 = this.p.out.x + this.p.out.w;
    ctx.fillStyle = colors.error;
    ctx.fillRect(x0, Math.round(y + this.rh) - 1, (x1 - x0) * p, 2);
  }
}
