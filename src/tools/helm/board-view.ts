import { columnsOf, eventsOf, STEP, type BoardEvent, type Columns } from "./board-layout.ts";
import { drawFrames, drawMark, drawSpans, fit } from "./board-marks.ts";
import type { Board, BoardRow, Cell } from "./board.ts";
import { HEAD, NARROW, arrow, clamp, cross, cut, easeInOut, easeOut, lerp, line, mono, part, sans, type Frame, type Stop } from "./draw.ts";
import { within, type Target } from "./links.ts";
import { rgba } from "./palette.ts";

const SHIFT = 320;

interface Phase {
  readonly event: BoardEvent;
  readonly p: number;
}

export class BoardView {
  private board: Board = { columns: [], rows: [], groups: [] };
  private before: Board | null = null;
  private oldRows = new Map<string, number>();
  private events: BoardEvent[] = [];
  private byRow = new Map<number, BoardEvent>();
  private start = -Infinity;
  private end = -Infinity;
  private rh = 17;
  private cw = 6.6;

  show(next: Board, before: Board | null, now: number | null): void {
    this.board = next;
    this.before = now === null ? null : before;
    this.events = this.before ? eventsOf(this.before, next) : [];
    this.oldRows = new Map(this.before?.rows.map((r, i) => [r.path, i]) ?? []);
    this.byRow.clear();
    for (const e of this.events) {
      const g = next.groups[e.group];
      if (g) for (let r = g.from - 1; r <= g.to; r++) this.byRow.set(r, e);
      else this.byRow.set(e.row, e);
    }
    this.start = now ?? -Infinity;
    this.end = now === null ? -Infinity : now + Math.max(SHIFT, ...this.events.map((e) => e.start + e.length));
  }

  busy(now: number): boolean {
    return now < this.end;
  }

  size(_width: number, height: number): number {
    const n = Math.max(1, this.board.rows.length);
    this.rh = clamp((Math.floor((height - HEAD - 4) / n) - 15) / 4) * 4 + 15;
    return HEAD + n * this.rh + 4;
  }

  private y(row: number, scroll: number): number {
    return HEAD + row * this.rh - scroll;
  }

  hit(_x: number, y: number): Target | null {
    const r = this.board.rows[Math.floor((y - HEAD) / this.rh)];
    return r ? { kind: "path", path: r.path } : null;
  }

  cell(path: string, x: number, width: number): Cell | null {
    const r = this.board.rows.find((b) => b.path === path);
    if (!r) return null;
    const c = columnsOf(this.board, width, this.cw, width < NARROW);
    const i = c.x.findIndex((cx, k) => x >= cx && x < cx + (c.w[k] ?? 0));
    return r.cells[i] ?? r.cells[r.winner] ?? null;
  }

  stops(): Stop[] {
    return this.board.rows.map((r, i) => ({ target: { kind: "path", path: r.path }, y: HEAD + i * this.rh, text: this.sentence(r) }));
  }

  sentence(r: BoardRow): string {
    const key = r.path;
    const from = this.board.columns[r.winner]?.label;
    if (r.removed) return `${key}: removed by null in ${this.board.columns[r.cells.findIndex((c) => c?.fate === "removes")]?.label ?? "a map above it"}`;
    const beaten = r.cells.flatMap((c, i) => (c?.fate === "beaten" ? [`${c.text} in ${this.board.columns[i]?.label}`] : []));
    if (r.merged === null) return beaten.length ? `${key}: overridden, ${beaten.join(", ")}` : key;
    return `${key}: ${r.merged}, from ${from ?? "several sources"}${beaten.length ? `, over ${beaten.join(", ")}` : ""}`;
  }

  sources(): string {
    return this.board.columns.map((c) => c.label).join(", ");
  }

  row(path: string): BoardRow | undefined {
    return this.board.rows.find((r) => r.path === path);
  }

  draw(f: Frame): void {
    const { ctx, width, height, now, scroll } = f;
    this.cw = f.cw;
    const narrow = width < NARROW;
    const t = now - this.start;
    const move = this.before ? easeInOut(clamp(t / SHIFT)) : 1;
    const to = columnsOf(this.board, width, f.cw, narrow);
    const from = this.before && move < 1 ? columnsOf(this.before, width, f.cw, narrow) : null;
    const at = (i: number): { x: number; w: number; a: number } => {
      const x = to.x[i] ?? 0;
      const w = to.w[i] ?? 0;
      if (!from || !this.before) return { x, w, a: 1 };
      const k = this.before.columns.findIndex((c) => c.id === this.board.columns[i]?.id);
      return k < 0 ? { x: x + (1 - move) * 28, w, a: move } : { x: lerp(from.x[k] ?? x, x, move), w: lerp(from.w[k] ?? w, w, move), a: 1 };
    };
    const cols: Columns = { keyW: lerp(from?.keyW ?? to.keyW, to.keyW, move), x: this.board.columns.map((_, i) => at(i).x), w: this.board.columns.map((_, i) => at(i).w), mergedX: lerp(from?.mergedX ?? to.mergedX, to.mergedX, move), mergedW: lerp(from?.mergedW ?? to.mergedW, to.mergedW, move) };
    const alphas = this.board.columns.map((_, i) => at(i).a);
    const bottom = Math.min(height, this.y(this.board.rows.length, scroll) + 3);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, HEAD - 1, width, height - HEAD + 1);
    ctx.clip();
    const phase = (row: number): Phase | null => {
      const event = this.byRow.get(row);
      return event ? { event, p: part(t, event.start, event.length) } : null;
    };
    const first = Math.max(0, Math.floor(scroll / this.rh) - 1);
    const last = Math.min(this.board.rows.length - 1, Math.ceil((scroll + height) / this.rh));
    this.wash(f, first, last);
    ctx.lineWidth = 1;
    for (const g of this.board.groups) {
      const p = phase(g.from);
      drawSpans(f, this.board, cols, g, this.y(g.from, scroll), this.rh, p?.p ?? 1, p !== null, this.alpha(f, g.path));
    }
    for (let i = first; i <= last; i++) this.tracks(f, cols, i, phase(i));
    this.sheets(f, cols, alphas, bottom);
    for (let i = first; i <= last; i++) this.texts(f, cols, alphas, i, phase(i), narrow);
    ctx.restore();
    this.head(f, cols, alphas, narrow);
  }

  private lit(f: Frame, path: string): boolean {
    if (!f.light) return false;
    for (const p of f.light.paths) if (within(path, p) || (!f.dims && within(p, path) && this.board.rows.every((r) => r.path !== p))) return true;
    return false;
  }

  private alpha(f: Frame, path: string): number {
    return f.dims && f.light && !this.lit(f, path) ? 0.36 : 1;
  }

  private wash(f: Frame, first: number, last: number): void {
    if (!f.light) return;
    f.ctx.fillStyle = rgba(f.colors.point, 0.1);
    for (let i = first; i <= last; i++) {
      const r = this.board.rows[i];
      if (r && this.lit(f, r.path)) f.ctx.fillRect(0, this.y(i, f.scroll), f.width, this.rh);
    }
  }

  private sheets(f: Frame, cols: Columns, alphas: readonly number[], bottom: number): void {
    const { ctx, colors } = f;
    this.board.columns.forEach((c, i) => {
      const x = Math.round(cols.x[i] ?? 0) + 0.5;
      const w = Math.round(cols.w[i] ?? 0) - 1;
      ctx.globalAlpha = alphas[i] ?? 1;
      ctx.fillStyle = rgba(colors.surface, 0.72);
      ctx.fillRect(x, HEAD - 1, w, bottom - HEAD + 1);
      ctx.strokeStyle = i === 0 ? colors.line : rgba(colors.tones[c.tone], 0.28);
      ctx.strokeRect(x, HEAD - 0.5, w, bottom - HEAD);
    });
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colors.strong;
    ctx.strokeRect(Math.round(cols.mergedX) + 0.5, HEAD - 0.5, Math.round(cols.mergedW) - 1, bottom - HEAD);
  }

  private head(f: Frame, cols: Columns, alphas: readonly number[], narrow: boolean): void {
    const { ctx, colors } = f;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    this.board.columns.forEach((c, i) => {
      const x = cols.x[i] ?? 0;
      ctx.globalAlpha = alphas[i] ?? 1;
      ctx.font = sans(colors, 500);
      ctx.fillStyle = colors.tones[c.tone];
      if (narrow) ctx.fillText(String(i + 1), x + (cols.w[i] ?? 0) / 2 - 3, HEAD - 8);
      else {
        ctx.fillText(String(i + 1), x + 1, HEAD - 8);
        ctx.fillText(fit(ctx, c.label, (cols.w[i] ?? 0) - 14), x + 13, HEAD - 8);
      }
    });
    ctx.globalAlpha = 1;
    ctx.font = sans(colors, 500);
    ctx.fillStyle = colors.text;
    ctx.fillText("Merged values", cols.mergedX + 1, HEAD - 8);
  }

  private blocker(r: BoardRow, i: number): number {
    for (let k = i + 1; k < r.cells.length; k++) {
      const c = r.cells[k];
      if (c && c.fate !== "joins") return k;
    }
    return -1;
  }

  private cellEnd(f: Frame, cols: Columns, r: BoardRow, i: number): number {
    const x = cols.x[i] ?? 0;
    const w = cols.w[i] ?? 0;
    if (f.width < NARROW) return x + w / 2 + 6;
    return x + 8 + cut(r.cells[i]?.text ?? "", w - 14, f.cw).length * f.cw + 5;
  }

  private tracks(f: Frame, cols: Columns, i: number, ph: Phase | null): void {
    const r = this.board.rows[i];
    if (!r || r.kind === "map" || (r.kind === "list" && r.winner >= 0)) return;
    const { ctx, colors } = f;
    const y = Math.round(this.y(i, f.scroll) + this.rh / 2) + 0.5;
    const p = ph ? easeInOut(ph.p) : 1;
    const inGroup = r.group !== "";
    const group = inGroup ? this.board.groups.find((g) => g.path === r.group) : undefined;
    const old = ph && this.before ? this.before.rows[this.oldRows.get(r.path) ?? -1] : undefined;
    const oldColumn = old && old.winner >= 0 ? this.board.columns.findIndex((c) => c.id === this.before?.columns[old.winner]?.id) : -1;
    ctx.globalAlpha = this.alpha(f, r.path);
    r.cells.forEach((c, k) => {
      if (!c || c.fate === "joins") return;
      if (inGroup && !(c.fate === "wins" && group && group.winner !== k)) return;
      const x0 = this.cellEnd(f, cols, r, k);
      if (c.fate === "wins") {
        const x1 = lerp(x0, cols.mergedX - 5, p);
        ctx.strokeStyle = rgba(colors.tones[this.board.columns[k]?.tone ?? "chart"], this.board.columns[k]?.tone === "chart" ? 0.45 : 0.85);
        ctx.fillStyle = ctx.strokeStyle;
        line(ctx, x0, y, x1, y);
        if (p === 1) arrow(ctx, x1 + 4, y);
        return;
      }
      const stop = this.blocker(r, k);
      if (c.fate === "removes") return;
      if (stop < 0) return;
      const at = (cols.x[stop] ?? 0) - 5;
      const x1 = k === oldColumn && p < 1 ? lerp(cols.mergedX - 5, at, p) : at;
      ctx.strokeStyle = rgba(colors.muted, 0.6);
      line(ctx, x0, y, x1, y);
      if (p > 0.6) line(ctx, at + 0.5, y - 4.5, at + 0.5, y + 4.5);
    });
    ctx.globalAlpha = 1;
  }

  private texts(f: Frame, cols: Columns, alphas: readonly number[], i: number, ph: Phase | null, narrow: boolean): void {
    const r = this.board.rows[i];
    if (!r) return;
    const { ctx, colors } = f;
    const top = this.y(i, f.scroll);
    const base = top + this.rh / 2 + 4;
    const mid = Math.round(top + this.rh / 2) + 0.5;
    const p = ph?.p ?? 1;
    const dim = this.alpha(f, r.path);
    const fresh = this.before && !this.oldRows.has(r.path) ? easeOut(clamp((f.now - this.start) / SHIFT)) : 1;
    ctx.font = mono(colors);
    ctx.textAlign = "left";
    ctx.globalAlpha = dim * fresh;
    ctx.fillStyle = r.kind === "map" || r.kind === "list" ? colors.muted : colors.text;
    ctx.fillText(cut(r.label, cols.keyW - r.depth * STEP - 6, f.cw), r.depth * STEP, base);
    const g = this.board.groups.find((x) => x.from === i);
    if (g) drawFrames(f, this.board, cols, g, top, this.rh, easeInOut(p));

    r.cells.forEach((c, k) => {
      if (!c) return;
      const x = (cols.x[k] ?? 0) + (r.group ? 10 : 8);
      const tone = colors.tones[this.board.columns[k]?.tone ?? "chart"];
      const lost = c.fate === "beaten" || c.fate === "removed";
      ctx.globalAlpha = dim * (alphas[k] ?? 1);
      if (narrow) {
        drawMark(f, (cols.x[k] ?? 0) + (cols.w[k] ?? 0) / 2, mid, c, tone);
        return;
      }
      const text = cut(c.text, (cols.w[k] ?? 0) - 14, f.cw);
      ctx.fillStyle = lost || c.fate === "joins" ? colors.muted : tone;
      ctx.fillText(text, x, base);
      if (lost && !r.group) {
        ctx.strokeStyle = rgba(colors.text, 0.7);
        line(ctx, x - 1, mid, x - 1 + (text.length * f.cw + 2) * (ph ? clamp(p * 1.6) : 1), mid);
      }
      if (c.fate === "removes") {
        ctx.strokeStyle = colors.error;
        ctx.lineWidth = 1.5;
        const cx = x + text.length * f.cw + 11;
        if (p > 0.05) cross(ctx, cx, mid, 4 * easeOut(clamp(p * 4)));
        ctx.lineWidth = 1;
      }
    });
    this.merged(f, cols, r, ph, dim, base, mid, narrow);
    ctx.globalAlpha = 1;
  }

  private merged(f: Frame, cols: Columns, r: BoardRow, ph: Phase | null, dim: number, base: number, mid: number, narrow: boolean): void {
    const { ctx, colors } = f;
    const x = cols.mergedX + (r.group ? 10 : 8);
    const room = cols.mergedW - 14;
    const old = ph && this.before ? this.before.rows[this.oldRows.get(r.path) ?? -1] : undefined;
    const p = ph?.p ?? 1;
    const landed = p >= 0.94;
    if (!landed && old?.merged) {
      ctx.globalAlpha = dim * (1 - clamp((p - 0.45) / 0.4) * 0.85);
      ctx.fillStyle = colors.tones[this.before?.columns[old.winner]?.tone ?? "chart"];
      ctx.fillText(cut(old.merged, room, f.cw), x, base);
    }
    if (r.removed) {
      ctx.globalAlpha = dim * (ph ? clamp((p - 0.7) / 0.3) : 1);
      ctx.fillStyle = colors.muted;
      ctx.font = sans(colors);
      ctx.fillText("removed", x, base);
      ctx.font = mono(colors);
      return;
    }
    if (r.merged === null) return;
    const tone = colors.tones[this.board.columns[r.winner]?.tone ?? "chart"];
    ctx.fillStyle = tone;
    if (landed) {
      ctx.globalAlpha = dim;
      ctx.fillText(cut(r.merged, room, f.cw), x, base);
      return;
    }
    if (p <= 0) return;
    const from = (cols.x[r.winner] ?? 0) + (narrow ? 4 : r.group ? 10 : 8);
    const at = lerp(from, x, easeInOut(p));
    const text = cut(r.merged, room, f.cw);
    ctx.globalAlpha = dim;
    ctx.fillStyle = colors.bg;
    ctx.fillRect(at - 3, mid - 7, text.length * f.cw + 6, 14);
    ctx.fillStyle = tone;
    ctx.fillText(text, at, base);
  }
}
