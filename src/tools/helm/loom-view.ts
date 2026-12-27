import { HEAD, NARROW, clamp, cut, easeInOut, easeOut, lerp, mono, part, sans, type Frame, type Stop } from "./draw.ts";
import type { Target } from "./links.ts";
import { bandsOf, notesOf, type Band, type Loom, type Note } from "./loom-layout.ts";
import { GLIDE, STILL, TRAVEL, UNFOLD, changeMotion, playMotion, type Motion, type Play } from "./loom-motion.ts";
import { LoomPen, type Panes } from "./loom-pen.ts";
import type { Entry, OutLine, Sheet } from "./origins.ts";
import { rgba } from "./palette.ts";
import type { Tone } from "./tones.ts";

const EMPTY: Sheet = { lines: [], template: [], brackets: [], entries: [], stop: 0, problem: 0, returned: true };
const RANK: readonly Tone[] = ["helper", "set", "file", "file2", "object", "chart", "text"];

export class LoomView {
  readonly spaces: boolean;
  private sheet: Sheet = EMPTY;
  private loom: Loom = bandsOf(EMPTY);
  private notes: Note[] = [];
  private old: { sheet: Sheet; loom: Loom } | null = null;
  private motion: Motion = STILL;
  private start = -Infinity;
  private rh = 16;
  private readonly pen = new LoomPen();
  private tones: Tone[] = [];

  constructor(spaces: boolean) {
    this.spaces = spaces;
  }

  show(next: Sheet, before: Sheet | null, now: number | null, play: Play | null = null, view: { top: number; height: number } = { top: 0, height: 600 }): void {
    this.sheet = next;
    this.loom = bandsOf(next);
    this.notes = notesOf(next, this.loom);
    this.tones = this.loom.bands.map((b) => this.toneOf(b));
    this.old = now !== null && before && !play ? { sheet: before, loom: bandsOf(before) } : null;
    this.start = now ?? -Infinity;
    if (now === null) this.motion = STILL;
    else if (play) this.motion = playMotion(next, this.loom, play, Math.floor(view.top / this.rh), Math.ceil(view.height / this.rh));
    else this.motion = this.old ? changeMotion(this.old.sheet, this.old.loom, next, this.loom, this.spaces) : STILL;
  }

  busy(now: number): boolean {
    return now < this.start + this.motion.end;
  }

  size(_width: number, _height: number): number {
    return HEAD + Math.max(this.loom.rows, (this.notes[this.notes.length - 1]?.row ?? 0) + 1) * this.rh + 6;
  }

  anchor(room: number, before: Sheet | null): number {
    const { stop, problem } = this.sheet;
    const row = problem ? (this.loom.outRow[problem - 1] ?? 0) : stop ? (this.loom.tplRow[stop - 1] ?? 0) : before ? this.changedRow(before) : 0;
    const y = HEAD + (row + 1) * this.rh;
    return problem || stop ? y + this.rh - Math.min(room, room * 0.3 + 240) : y > room * 0.8 ? y - room * 0.5 : 0;
  }

  private changedRow(before: Sheet): number {
    const { outFrom, ghosts } = changeMotion(before, bandsOf(before), this.sheet, this.loom, this.spaces);
    const fresh = outFrom.findIndex((r) => r < 0);
    return Math.min(ghosts[0]?.row ?? Infinity, fresh < 0 ? Infinity : (this.loom.outRow[fresh] ?? 0), this.loom.rows - 1);
  }

  private panes(width: number): Panes {
    if (width < NARROW) return { rail: null, tpl: { x: 0, w: 24 }, out: { x: 40, w: width - 40 }, numbers: true };
    if (this.spaces) {
      const w = Math.round(Math.max(width * 0.46, Math.min(width * 0.52, 368)));
      return { rail: null, tpl: { x: 0, w }, out: { x: w + 34, w: width - w - 34 }, numbers: false };
    }
    const rail = Math.round(Math.max(178, width * 0.2));
    const tpl = Math.round(width * 0.318);
    return { rail: { x: 0, w: rail }, tpl: { x: rail + 20, w: tpl }, out: { x: rail + tpl + 50, w: width - rail - tpl - 50 }, numbers: false };
  }

  private toneOf(b: Band): Tone {
    let best = RANK.length - 1;
    for (let i = b.from; i < b.to; i++) for (const p of this.sheet.lines[i]?.pieces ?? []) best = Math.min(best, RANK.indexOf(p.tone));
    return RANK[best] ?? "text";
  }

  hit(x: number, y: number, width: number): Target | null {
    const p = this.panes(width);
    const row = Math.floor((y - HEAD) / this.rh);
    if (p.rail && x < p.rail.x + p.rail.w + 6) {
      const e = this.sheet.entries[this.notes.find((n) => n.row === row)?.entry ?? -1];
      return e ? targetOf(e) : null;
    }
    const b = this.loom.bands.find((k) => row >= k.row && row < k.row + Math.max(1, k.to - k.from));
    if (!b) return null;
    if (x < p.out.x - 8 || b.to === b.from) return b.tpl ? { kind: "tpl", line: b.tpl } : null;
    return { kind: "out", line: b.from + row - b.row };
  }

  stops(): Stop[] {
    const out: Stop[] = [];
    for (const b of this.loom.bands) {
      const y = HEAD + b.row * this.rh;
      if (b.to === b.from) {
        if (b.tpl) out.push({ target: { kind: "tpl", line: b.tpl }, y, text: `Template line ${b.tpl}: ${this.sheet.template[b.tpl - 1]?.text.trim() || "empty"}, writes nothing` });
        continue;
      }
      for (let i = b.from; i < b.to; i++) out.push({ target: { kind: "out", line: i }, y: y + (i - b.from) * this.rh, text: this.sentence(i) });
    }
    return out;
  }

  sentence(i: number): string {
    const l = this.sheet.lines[i];
    if (!l) return "";
    const values = [...new Set(l.pieces.filter((p) => p.path).map((p) => p.path.replace(/^Values\./, "")))];
    return [l.text.trim() || "empty line", l.tpl ? `template line ${l.tpl}` : "", l.helper ? `through ${l.helper}` : "", values.length ? `value ${values.join(", ")}` : ""].filter(Boolean).join(", ");
  }

  draw(f: Frame): void {
    const { ctx, colors, width, height, now, scroll } = f;
    const p = this.panes(width);
    const m = this.motion;
    const t = now - this.start;
    const glide = this.old ? easeInOut(part(t, m.layout, GLIDE)) : 1;
    const top = (row: number): number => HEAD + row * this.rh - scroll;
    const tplRow = (i: number): number => lerp(this.old && (m.tplFrom[i] ?? -1) >= 0 ? (m.tplFrom[i] as number) : (this.loom.tplRow[i] ?? 0), this.loom.tplRow[i] ?? 0, glide);
    const outRow = (i: number): number => lerp(this.old && (m.outFrom[i] ?? -1) >= 0 ? (m.outFrom[i] as number) : (this.loom.outRow[i] ?? 0), this.loom.outRow[i] ?? 0, glide);
    const bandAt = (i: number): number => (m.bands.has(i) ? easeOut(part(t, m.bands.get(i) as number, UNFOLD)) : 1);
    const pen = this.pen;
    const shown = this.old && t < m.layout && sameText(this.old.sheet, this.sheet) ? this.old.sheet : this.sheet;
    pen.begin(f, p, shown, this.rh, this.spaces);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, HEAD - 1, width, height - HEAD + 1);
    ctx.clip();
    if (!p.numbers) pen.paper(p.tpl, top(0), this.loom.rows * this.rh);
    ctx.font = mono(colors);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";

    this.loom.bands.forEach((b, i) => {
      const on = bandAt(i);
      const ty = b.tpl ? top(b.again ? b.row : tplRow(b.tpl - 1)) : top(b.row);
      let y0 = ty + this.rh / 2;
      let y1 = y0;
      let old = 1;
      if (b.to > b.from) {
        y0 = top(outRow(b.from));
        y1 = lerp(y0, top(outRow(b.to - 1)) + this.rh, on);
        old = this.old && (m.outFrom[b.from] ?? -1) < 0 ? glide : 1;
        y1 = lerp(y0, y1, old);
      } else {
        const gone = m.ghosts.filter((g) => g.tpl === b.tpl && b.tpl > 0);
        const first = gone[0];
        const last = gone[gone.length - 1];
        const g = first ? easeInOut(part(t, first.start, GLIDE)) : 1;
        if (first && last && g < 1) {
          y1 = lerp(top(last.row) + this.rh, y1, g);
          y0 = lerp(top(first.row), y0, g);
        }
      }
      if (Math.max(y1, ty + this.rh) < 0 || Math.min(y0, ty) > height) return;
      pen.band(b, this.tones[i] ?? "text", ty, y0, y1, on);
      if (b.tpl) pen.template(b, ty);
      else if (!p.numbers) pen.blank(p.tpl, ty, b.to - b.from);
      for (let k = b.from; k < b.to; k++) {
        const l = this.sheet.lines[k] as OutLine;
        const alpha = on * (this.old && (m.outFrom[k] ?? -1) < 0 ? glide : 1);
        if (alpha > 0.02) pen.output(l, k, top(outRow(k)), alpha, (m.shift[k] ?? 0) * (1 - glide));
      }
    });
    for (const g of m.ghosts) {
      const gone = part(t, g.start, GLIDE);
      const l = this.old?.sheet.lines[g.line];
      if (l && gone < 1) pen.output(l, -1, top(g.row), 1 - gone, 0);
    }
    pen.brackets(tplRow, top);
    if (this.sheet.problem) pen.problem(top(outRow(this.sheet.problem - 1)), glide);
    if (this.sheet.stop) pen.stop(top(tplRow(this.sheet.stop - 1)), this.old ? part(t, m.layout, 260) : 1);
    if (p.rail) this.rail(f, p.rail, p, t, tplRow, top);
    ctx.restore();
    this.head(f, p, shown);
  }

  private rail(f: Frame, rail: { x: number; w: number }, p: Panes, t: number, tplRow: (i: number) => number, top: (row: number) => number): void {
    const { ctx, colors, cw, light } = f;
    const x1 = rail.x + rail.w;
    for (const n of this.notes) {
      const e = this.sheet.entries[n.entry] as Entry;
      const y = top(n.row);
      const lit = light !== null && (e.path ? light.paths.has(e.path) || [...light.paths].some((q) => q.startsWith(`${e.path}.`) || q.startsWith(`${e.path}[`)) : light.helpers.has(e.label));
      const quiet = f.dims && light && !lit ? 0.3 : 1;
      const color = e.failed ? colors.error : colors.tones[e.tone];
      const text = e.text;
      const room = Math.floor((rail.w - 4) / cw);
      const value = text.slice(0, Math.max(room - e.label.length - 1, 6));
      const label = cut(e.label, (room - value.length - 1) * cw, cw);
      const clipped = value.length < text.length;
      for (const l of e.lines) {
        const ly = top(tplRow(l - 1)) + this.rh / 2;
        if ((ly < 0 && y < 0) || (ly > f.height && y > f.height)) continue;
        ctx.globalAlpha = quiet * (lit ? 1 : e.missing ? 0.7 : 0.42);
        ctx.strokeStyle = color;
        ctx.lineWidth = lit ? 1.5 : 1;
        if (e.missing || e.failed) ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.moveTo(x1 - 2, y + this.rh / 2);
        ctx.bezierCurveTo(x1 + 12, y + this.rh / 2, p.tpl.x - 14, ly, p.tpl.x, ly);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.lineWidth = 1;
      if (y + this.rh < 0 || y > f.height) continue;
      ctx.globalAlpha = quiet;
      if (lit) {
        ctx.fillStyle = rgba(colors.point, 0.12);
        ctx.fillRect(rail.x, y, rail.w - 2, this.rh);
      }
      const base = y + this.rh / 2 + 4;
      ctx.fillStyle = lit ? colors.text : colors.muted;
      ctx.fillText(label, rail.x + 1, base);
      ctx.fillStyle = color;
      const vx = x1 - 4 - value.length * cw;
      ctx.fillText(clipped ? value.slice(0, -2) : value, vx, base);
      if (clipped) {
        ctx.globalAlpha = quiet * 0.4;
        ctx.fillText(value.slice(-2), vx + (value.length - 2) * cw, base);
      }
    }
    for (const v of this.motion.travels) {
      const e = this.sheet.entries[v.entry];
      const n = this.notes.find((k) => k.entry === v.entry);
      if (!e || !n) continue;
      const go = part(t, v.start, TRAVEL);
      const after = part(t, v.start + TRAVEL, 300);
      const value = cut(e.text, 110, cw);
      const color = e.failed ? colors.error : colors.tones[e.tone];
      for (const l of e.lines) this.traveller(f, p, e, l, value, color, go, after, { x: x1 - 4 - value.length * cw, y: top(n.row) }, top(tplRow(l - 1)), top);
    }
    ctx.globalAlpha = 1;
  }

  private traveller(f: Frame, p: Panes, e: Entry, l: number, value: string, color: string, go: number, after: number, from: { x: number; y: number }, ly: number, top: (row: number) => number): void {
    const { ctx, cw, colors } = f;
    const hole = this.sheet.template[l - 1]?.holes.find((h) => h.paths.includes(e.path) || h.helpers.includes(e.label));
    const hx = p.tpl.x + 6 + Math.min((hole?.from ?? 0) * cw, p.tpl.w - 60);
    const at = this.sheet.lines.findIndex((x) => x.tpl === l && x.pieces.some((q) => q.path === e.path && q.to > q.from));
    const piece = at >= 0 && e.path ? this.sheet.lines[at]?.pieces.find((q) => q.path === e.path) : undefined;
    const single = piece && !value.includes(" ");
    if (go <= 0) return;
    if (go < 1) {
      const first = single ? 0.58 : 1;
      const a = easeInOut(clamp(go / first));
      let x = lerp(from.x, hx, a);
      let y = lerp(from.y, ly, a);
      if (single && go > first) {
        const b = easeInOut((go - first) / (1 - first));
        x = lerp(hx, p.out.x + 6 + piece.from * cw, b);
        y = lerp(ly, top(this.loom.outRow[at] ?? 0), b);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors.bg;
      ctx.fillRect(x - 3, y + 1, value.length * cw + 6, this.rh - 2);
      ctx.strokeStyle = rgba(color, 0.6);
      ctx.strokeRect(x - 2.5, y + 1.5, value.length * cw + 5, this.rh - 3);
      ctx.fillStyle = color;
      ctx.fillText(value, x, y + this.rh / 2 + 4);
    } else if (after < 1 && single) {
      ctx.globalAlpha = 1 - after;
      ctx.fillStyle = rgba(color, 0.28);
      ctx.fillRect(p.out.x + 5 + piece.from * cw, top(this.loom.outRow[at] ?? 0) + 1, Math.min((piece.to - piece.from) * cw + 2, p.out.x + p.out.w - 5 - (p.out.x + 5 + piece.from * cw)), this.rh - 2);
    }
    ctx.globalAlpha = 1;
  }

  private head(f: Frame, p: Panes, sheet: Sheet): void {
    const { ctx, colors } = f;
    const { stop, problem, returned } = sheet;
    ctx.font = sans(colors, 500);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillStyle = colors.text;
    const base = HEAD - 8;
    if (p.rail) ctx.fillText("Values and templates used", p.rail.x + 1, base);
    if (!p.numbers) ctx.fillText("deployment.yaml", p.tpl.x + 1, base);
    ctx.fillStyle = problem || !returned ? colors.error : colors.text;
    ctx.fillText(problem ? "Manifest, not valid YAML" : !returned ? (stop ? "No manifest, stopped here" : "No manifest") : "Manifest", p.out.x + 1, base);
    if (this.spaces) this.pen.ruler();
  }
}

function sameText(a: Sheet, b: Sheet): boolean {
  return a.template.length === b.template.length && a.template.every((l, i) => l.text === b.template[i]?.text);
}

export function targetOf(e: Entry): Target {
  return e.path ? { kind: "path", path: e.path } : { kind: "helper", name: e.label };
}
