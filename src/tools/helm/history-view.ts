import { NARROW, arrow, clamp, cross, cut, easeInOut, easeOut, lerp, line, mono, part, sans, type Frame, type Stop } from "./draw.ts";
import { SLOTS, comparison, rolloutOf, suppliedText, type Rollout, type Row, type Sheetlet } from "./history-layout.ts";
import type { History } from "./history.ts";
import type { Target } from "./links.ts";
import type { Result } from "./model.ts";
import { rgba } from "./palette.ts";

export const TABS = 26;
const STATUS = 15;
const LINE = 16;
const COPY = 760;

const WORD: Readonly<Record<Sheetlet["state"], string>> = {
  deployed: "deployed",
  superseded: "superseded",
  failed: "failed",
  next: "not run yet",
  never: "not stored",
  error: "error",
};

const NARROW_WORD: typeof WORD = { ...WORD, superseded: "old", next: "next", never: "none" };

const EMPTY: Rollout = { sheets: [], hidden: 0 };

export class HistoryView {
  private now: Rollout = EMPTY;
  private before: Rollout | null = null;
  private start = -Infinity;
  private length = 0;
  private picked = 0;
  private pickedAt = -Infinity;
  private title = "";
  private rows: Row[] = [];
  private supplied: string[] = [];
  private paperH = 180;
  private arc = 32;
  private under = 24;
  private narrow = false;
  private lead = 0;

  show(history: History, candidate: Result | null, stores: boolean, before: { history: History; candidate: Result | null; stores: boolean } | null, now: number | null): void {
    this.now = rolloutOf(history, candidate, stores);
    this.before = now !== null && before ? rolloutOf(before.history, before.candidate, before.stores) : null;
    this.start = now ?? -Infinity;
    this.length = this.now.sheets.at(-1)?.copyOf ? COPY + 240 : 620;
    this.pick(this.now.sheets.at(-1)?.number ?? 0, null);
  }

  pick(number: number, now: number | null): void {
    this.picked = number;
    this.pickedAt = now ?? -Infinity;
    this.compare();
    const s = this.now.sheets.find((x) => x.number === number);
    this.supplied = s ? suppliedText(s.result) : [];
  }

  private compare(): void {
    const { title, rows } = comparison(this.now, this.picked, this.narrow ? 1 : 2);
    this.title = title;
    this.rows = rows;
    this.lead = this.narrow ? Math.min(99, ...rows.filter((r) => r.text.trim()).map((r) => r.text.length - r.text.trimStart().length)) : 0;
  }

  get selected(): number {
    return this.picked;
  }

  labels(): { number: number; text: string; name: string }[] {
    return this.now.sheets.map((s) => ({ number: s.number, text: String(s.number), name: s.state === "never" ? "Output of helm template, not stored" : `Revision ${s.number}, ${WORD[s.state]}` }));
  }

  busy(now: number): boolean {
    return now < this.start + (this.before ? this.length : 0) || now < this.pickedAt + 200;
  }

  size(width: number, height: number): number {
    const narrow = width < NARROW;
    if (narrow !== this.narrow) {
      this.narrow = narrow;
      this.compare();
    }
    this.arc = narrow ? 23 : 32;
    this.under = narrow ? 20 : 24;
    this.paperH = Math.round(narrow ? lerp(50, 130, clamp((height - 220) / 260)) : lerp(90, 250, clamp((height * 0.385 - 90) / 160)));
    return this.lower() + Math.max(this.rows.length, narrow ? 0 : this.supplied.length) * LINE + 12;
  }

  private lower(): number {
    return TABS + STATUS + this.arc + this.paperH + this.under + (this.narrow ? 29 : 34);
  }

  hit(x: number, y: number, width: number): Target | null {
    if (y > this.lower() - 30) return null;
    const s = this.now.sheets[Math.floor((x / width) * SLOTS)];
    return s ? { kind: "revision", number: s.number } : null;
  }

  stops(): Stop[] {
    return this.now.sheets.map((s) => ({ target: { kind: "revision", number: s.number }, y: 0, text: this.sentence(s.number) }));
  }

  sentence(number: number): string {
    const s = this.now.sheets.find((x) => x.number === number);
    if (!s) return "";
    const changes = s.changed.size + s.removed ? `, ${s.changed.size} ${s.changed.size === 1 ? "line" : "lines"} added, ${s.removed} removed` : "";
    return `${s.state === "never" ? "helm template" : `Revision ${s.number}`}, ${WORD[s.state]}${s.copyOf ? `, copy of ${s.copyOf}` : changes}${s.applied ? ", in the cluster" : ""}`;
  }

  summary(): string {
    return `${this.now.sheets.map((s) => this.sentence(s.number)).join(". ")}. ${this.title}`;
  }

  draw(f: Frame): void {
    const { ctx, width, now, scroll } = f;
    const slot = width / SLOTS;
    const gap = width < NARROW ? 6 : 14;
    const top = TABS + STATUS + this.arc - scroll;
    const t = this.before ? now - this.start : Infinity;
    const p = this.before ? easeInOut(clamp(t / 420)) : 1;
    const slide = this.before ? (this.now.hidden - this.before.hidden) * (1 - p) : 0;
    ctx.textBaseline = "alphabetic";
    this.now.sheets.forEach((s, i) => {
      const x = (i + slide) * slot;
      const was = this.before?.sheets.find((o) => o.number === s.number);
      const copy = s.copyOf > 0 && this.before && was?.state !== s.state;
      const enter = !this.before || was ? 1 : easeOut(clamp(t / 420));
      const source = this.now.sheets.findIndex((o) => o.number === s.copyOf);
      let dx = (1 - enter) * 34;
      let dy = 0;
      let a = enter;
      let solid = true;
      if (copy && source >= 0) {
        const c = easeInOut(clamp(t / COPY));
        dx = (1 - c) * (source - i) * slot;
        dy = -Math.sin(c * Math.PI) * 30;
        a = 1;
        solid = c >= 1;
      }
      this.paper(f, s, x + dx, top + dy, slot - gap, a, was && !copy ? 1 : solid ? part(t, copy ? COPY : 260, 240) : 0, !solid);
    });
    this.arcs(f, slot, gap, top, slide, t);
    this.cluster(f, slot, gap, top + this.paperH + 14, this.before ? easeInOut(clamp(t / (this.now.sheets.at(-1)?.copyOf ? COPY : 420))) : 1, slide);
    this.detail(f, width, this.lower() - scroll);
  }

  private color(f: Frame, s: Sheetlet): string {
    return s.state === "failed" || s.state === "error" ? f.colors.error : s.state === "deployed" ? f.colors.added : f.colors.muted;
  }

  private paper(f: Frame, s: Sheetlet, x: number, y: number, w: number, a: number, marks: number, flying: boolean): void {
    const { ctx, colors } = f;
    const h = this.paperH;
    const px = Math.round(x) + 0.5;
    const py = Math.round(y) + 0.5;
    const on = s.number === this.picked;
    ctx.globalAlpha = a;
    ctx.fillStyle = flying ? colors.surface : rgba(colors.surface, 0.8);
    ctx.fillRect(px, py, w, h);
    ctx.strokeStyle = on ? colors.point : s.state === "failed" || s.state === "error" ? rgba(colors.error, 0.7) : colors.strong;
    if (s.state === "next" || s.state === "never" || s.state === "error") ctx.setLineDash([4, 3]);
    ctx.strokeRect(px, py, w, h);
    ctx.setLineDash([]);
    if (s.state === "error") {
      ctx.strokeStyle = colors.error;
      cross(ctx, px + w / 2, py + h / 2, 9);
    }
    const pitch = Math.min(3.8, (h - 10) / Math.max(1, s.lines.length));
    const unit = (w - 14) / 56;
    const bar = Math.max(0.8, Math.min(2, pitch * 0.55));
    const quiet = s.state === "superseded" ? 0.3 : 0.44;
    s.lines.forEach((text, i) => {
      const lead = text.length - text.trimStart().length;
      const ly = py + 6 + i * pitch;
      const lx = px + 8 + lead * unit;
      const lw = Math.min(Math.max(1.5, (text.length - lead) * unit), px + w - 4 - lx);
      if (s.changed.has(i) && marks > 0) {
        ctx.globalAlpha = a * marks;
        ctx.fillStyle = colors.added;
        ctx.fillRect(lx, ly - 0.4, lw, bar + 0.8);
        ctx.fillRect(px - 3, ly - 0.4, 6, bar + 0.8);
        ctx.globalAlpha = a;
      } else {
        ctx.fillStyle = rgba(colors.text, quiet);
        ctx.fillRect(lx, ly, lw, bar);
      }
    });
    if (!flying) {
      ctx.font = f.width < NARROW ? `500 11px ${colors.sans}` : sans(colors, 500);
      ctx.textAlign = "left";
      ctx.fillStyle = this.color(f, s);
      const word = f.width < NARROW ? NARROW_WORD[s.state] : WORD[s.state];
      ctx.fillText(word, px, TABS + 12 - f.scroll);
    }
    ctx.globalAlpha = 1;
  }

  private arcs(f: Frame, slot: number, gap: number, top: number, slide: number, t: number): void {
    const { ctx, colors } = f;
    this.now.sheets.forEach((s, i) => {
      const from = this.now.sheets.findIndex((o) => o.number === s.copyOf);
      if (!s.copyOf || from < 0) return;
      const x0 = (from + slide) * slot + (slot - gap) / 2;
      const x1 = (i + slide) * slot + (slot - gap) / 2;
      const p = this.before && this.before.sheets.find((o) => o.number === s.number)?.state !== s.state ? easeInOut(clamp(t / COPY)) : 1;
      ctx.strokeStyle = s.state === "next" ? colors.muted : colors.point;
      if (s.state === "next") ctx.setLineDash([3, 3]);
      ctx.beginPath();
      for (let k = 0; k <= 24; k++) {
        const u = (k / 24) * p;
        const x = lerp(x0, x1, u);
        const y = top - 4 - Math.sin(u * Math.PI) * (this.arc - 9);
        if (k) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      if (p < 1) return;
      ctx.globalAlpha = this.before ? part(t, COPY, 160) : 1;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.save();
      ctx.translate(x1, top - 1);
      ctx.rotate(Math.PI / 2 - 0.25);
      arrow(ctx, 0, 0);
      ctx.restore();
      ctx.font = sans(colors);
      ctx.textAlign = "center";
      const label = `copy of ${s.copyOf}`;
      const mid = (x0 + x1) / 2;
      const w = ctx.measureText(label).width + 8;
      ctx.fillStyle = colors.bg;
      ctx.fillRect(mid - w / 2, top - this.arc - 2, w, 14);
      ctx.fillStyle = colors.point;
      ctx.fillText(label, mid, top - this.arc + 9);
      ctx.textAlign = "left";
      ctx.globalAlpha = 1;
    });
  }

  private cluster(f: Frame, slot: number, gap: number, y: number, p: number, slide: number): void {
    const { ctx, colors } = f;
    const at = this.now.sheets.findIndex((s) => s.applied);
    if (at < 0) return;
    const number = this.before?.sheets.find((s) => s.applied)?.number;
    const old = this.now.sheets.findIndex((s) => s.number === number);
    const x = (lerp(old < 0 ? at : old, at, p) + slide) * slot;
    ctx.fillStyle = colors.text;
    ctx.font = sans(colors, 500);
    const mid = x + (slot - gap) / 2;
    ctx.beginPath();
    ctx.moveTo(mid, y - 11);
    ctx.lineTo(mid - 5, y - 4);
    ctx.lineTo(mid + 5, y - 4);
    ctx.closePath();
    ctx.fill();
    ctx.textAlign = "center";
    ctx.fillText(f.width < NARROW ? "in cluster" : "in the cluster", Math.min(f.width - 32, Math.max(30, mid)), y + 8);
    ctx.textAlign = "left";
  }

  private detail(f: Frame, width: number, y: number): void {
    const { ctx, colors, cw, now, height } = f;
    const narrow = width < NARROW;
    const a = easeOut(part(now, this.pickedAt, 200));
    const left = narrow ? width : Math.round(width * 0.62);
    const edge = Math.round(y - (narrow ? 27 : 32)) + 0.5;
    ctx.strokeStyle = colors.line;
    line(ctx, 0, edge, width, edge);
    ctx.font = sans(colors, 500);
    ctx.fillStyle = colors.text;
    ctx.fillText(this.title, 0, y - (narrow ? 10 : 13));
    if (!narrow) ctx.fillText(`Values supplied`, left + 24, y - 13);
    ctx.font = mono(colors);
    ctx.globalAlpha = a;
    this.rows.forEach((r, i) => {
      const ly = y + i * LINE;
      if (ly < -LINE || ly > height + LINE) return;
      if (r.sign === "+" || r.sign === "-") {
        ctx.fillStyle = r.sign === "+" ? rgba(colors.added, 0.13) : rgba(colors.text, 0.05);
        ctx.fillRect(0, ly - 4, left - 8, LINE);
      }
      ctx.fillStyle = r.sign === "+" ? colors.added : r.sign === "-" ? colors.text : colors.muted;
      ctx.fillText(r.sign.trim(), 5, ly + 8);
      const text = cut(r.text.slice(this.lead), left - 32, cw);
      ctx.fillText(text, 20, ly + 8);
      if (r.sign === "-") {
        const lead = text.length - text.trimStart().length;
        ctx.strokeStyle = rgba(colors.text, 0.55);
        line(ctx, 20 + lead * cw, Math.round(ly + 4) + 0.5, 20 + text.length * cw, Math.round(ly + 4) + 0.5);
      }
    });
    if (!narrow) {
      line(ctx, left + 8.5, edge, left + 8.5, height);
      ctx.fillStyle = colors.muted;
      this.supplied.forEach((text, i) => {
        const ly = y + i * LINE;
        if (ly < -LINE || ly > height + LINE) return;
        ctx.fillText(cut(text, width - left - 26, cw), left + 24, ly + 8);
      });
    }
    ctx.globalAlpha = 1;
  }
}
