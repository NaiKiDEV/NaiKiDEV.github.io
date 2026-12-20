import { TICKS, type Frame } from "./loop.ts";
import { palette, rgba, type Palette } from "./palette.ts";

export interface TimelinePaint {
  readonly frames: readonly Frame[];
  readonly step: number;
  readonly clock: number;
  readonly time: number;
  readonly acc: number;
  readonly accumulates: boolean;
  readonly blends: boolean;
  readonly values: Readonly<Record<Lane, string>>;
  readonly focus: ReadonlySet<string>;
}

export type Lane = "frames" | "steps" | "acc" | "factor";

const LANES: readonly { id: Lane; label: string; top: number }[] = [
  { id: "frames", label: "Frames", top: 0 },
  { id: "steps", label: "Steps", top: 40 },
  { id: "acc", label: "Accumulator", top: 74 },
  { id: "factor", label: "Interpolation", top: 108 },
];
const LANE_H = 28;
const AXIS = 142;
export const TIMELINE_HEIGHT = 158;

export class TimelineView {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private colors: Palette;
  private width = 0;
  private height = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D context");
    this.ctx = ctx;
    this.colors = palette();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    this.width = rect.width;
    this.height = rect.height;
    if (w !== this.canvas.width || h !== this.canvas.height) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.colors = palette();
  }

  draw(p: TimelinePaint): void {
    const { ctx, colors } = this;
    const narrow = this.width < 480;
    const gutter = narrow ? 88 : 98;
    const x0 = gutter;
    const x1 = this.width - 2;
    const plot = Math.max(1, x1 - x0);
    const span = Math.max(400, plot * 0.9) * (TICKS / 1000);
    const right = p.clock + span * 0.04;
    const left = right - span;
    const x = (t: number): number => x0 + ((t - left) / span) * plot;
    const visible = (t: number): boolean => t >= left - span * 0.05 && t <= right;
    const lane = (id: Lane): number => LANES.find((l) => l.id === id)!.top;
    const lit = [...p.focus].filter((f): f is Lane => LANES.some((l) => l.id === f));
    const dropFocus = p.focus.has("dropped");
    const drawnFocus = p.focus.has("drawn");
    const dim = (id: Lane): number => (lit.length === 0 || lit.includes(id) ? 1 : 0.3);
    const latest = p.frames[p.frames.length - 1];

    ctx.clearRect(0, 0, this.width, this.height);

    ctx.textBaseline = "alphabetic";
    for (const l of LANES) {
      const on = lit.includes(l.id);
      ctx.font = `500 ${narrow ? 10.5 : 11}px ${colors.sans}`;
      ctx.fillStyle = on ? colors.cyan : colors.muted;
      ctx.textAlign = "left";
      ctx.fillText(l.label, 0, l.top + 11);
      ctx.font = `${narrow ? 9.5 : 10.5}px ${colors.mono}`;
      ctx.fillStyle = on ? colors.cyan : colors.text;
      ctx.fillText(p.values[l.id], 0, l.top + 24);
      ctx.strokeStyle = colors.line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0, l.top + LANE_H + 0.5);
      ctx.lineTo(x1, l.top + LANE_H + 0.5);
      ctx.stroke();
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 0, plot, this.height);
    ctx.clip();

    ctx.font = `10px ${colors.mono}`;
    ctx.textAlign = "center";
    const tickEvery = TICKS / 10;
    for (let t = Math.ceil(left / tickEvery) * tickEvery; t <= right; t += tickEvery) {
      if (t < 0) continue;
      const tx = Math.round(x(t)) + 0.5;
      ctx.strokeStyle = colors.grid;
      ctx.beginPath();
      ctx.moveTo(tx, 0);
      ctx.lineTo(tx, AXIS - 2);
      ctx.stroke();
      if (tx < x0 + 16 || tx > x1 - 16) continue;
      ctx.fillStyle = colors.muted;
      ctx.fillText(`${(t / TICKS).toFixed(1)} s`, tx, AXIS + 12);
    }

    const fTop = lane("frames") + 2;
    const fBottom = lane("frames") + LANE_H - 2;
    const sTop = lane("steps") + 4;
    const sBottom = lane("steps") + LANE_H - 2;

    ctx.lineWidth = 1;
    for (const f of p.frames) {
      if (!visible(f.time) && !f.ends.some(visible)) continue;
      const current = f === latest;
      ctx.globalAlpha = dim("steps") * (current ? 0.9 : 0.28);
      ctx.strokeStyle = current ? colors.cyan : colors.text;
      ctx.beginPath();
      for (const e of f.ends) {
        ctx.moveTo(x(f.time), fBottom);
        ctx.lineTo(x(e), sTop);
      }
      ctx.stroke();
    }

    let prevTime: number | null = null;
    ctx.font = `10px ${colors.mono}`;
    for (const f of p.frames) {
      const current = f === latest;
      const fx = Math.round(x(f.time)) + 0.5;
      if (visible(f.time)) {
        ctx.globalAlpha = dim("frames");
        ctx.strokeStyle = current ? colors.cyan : rgba(colors.text, 0.8);
        ctx.lineWidth = current ? 1.6 : 1;
        ctx.beginPath();
        ctx.moveTo(fx, fTop);
        ctx.lineTo(fx, fBottom);
        ctx.stroke();
        const start = f.time - f.delta;
        if (p.accumulates && prevTime === start && start >= left && fx - x(start) >= 16) {
          ctx.fillStyle = current ? colors.cyan : colors.muted;
          ctx.fillText(String(f.steps), (fx + x(start)) / 2, fTop + 15);
        }
      }
      prevTime = f.time;

      ctx.lineWidth = 1;
      for (const e of f.ends) {
        if (!visible(e)) continue;
        ctx.globalAlpha = dim("steps");
        ctx.strokeStyle = current ? colors.cyan : rgba(colors.text, 0.8);
        const ex = Math.round(x(e)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(ex, sTop);
        ctx.lineTo(ex, sBottom);
        ctx.stroke();
      }
      if (f.dropped > 0) {
        const from = f.ends[f.ends.length - 1] ?? f.time - f.after - f.dropped;
        const a = x(from);
        const b = x(from + f.dropped);
        ctx.globalAlpha = lit.length && !dropFocus && !lit.includes("steps") ? 0.3 : 1;
        ctx.fillStyle = rgba(colors.coral, dropFocus ? 0.32 : 0.16);
        ctx.fillRect(a, sTop, b - a, sBottom - sTop);
        ctx.strokeStyle = rgba(colors.coral, dropFocus ? 1 : 0.7);
        ctx.beginPath();
        for (let hx = a - (sBottom - sTop); hx < b; hx += 5) {
          ctx.moveTo(Math.max(a, hx), sBottom - Math.max(0, a - hx));
          ctx.lineTo(Math.min(b, hx + (sBottom - sTop)), sTop + Math.max(0, hx + (sBottom - sTop) - b));
        }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    if (latest) {
      const dx = x(latest.shown);
      ctx.globalAlpha = lit.length && !drawnFocus ? 0.3 : 1;
      ctx.fillStyle = colors.cyan;
      ctx.beginPath();
      ctx.moveTo(dx, sBottom + 1);
      ctx.lineTo(dx - 4, sBottom + 7);
      ctx.lineTo(dx + 4, sBottom + 7);
      ctx.closePath();
      ctx.fill();
      if (drawnFocus) {
        ctx.strokeStyle = colors.cyan;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(dx, fTop);
        ctx.lineTo(dx, sBottom);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.globalAlpha = 1;
    }

    const aTop = lane("acc") + 3;
    const aBottom = lane("acc") + LANE_H;
    const aH = aBottom - aTop;
    if (p.accumulates) {
      const ay = (v: number): number => aBottom - Math.min(1, Math.max(0, v / (2 * p.step))) * aH;
      ctx.globalAlpha = dim("acc");
      ctx.strokeStyle = colors.lineStrong;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x0, Math.round(ay(p.step)) + 0.5);
      ctx.lineTo(x1, Math.round(ay(p.step)) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      const points: [number, number][] = [];
      for (let i = 0; i < p.frames.length; i++) {
        const f = p.frames[i]!;
        const next = p.frames[i + 1];
        if (next && next.time < left) continue;
        if (f.time > right) break;
        if (points.length) points.push([x(f.time), ay(f.before)]);
        points.push([x(f.time), ay(f.after)]);
      }
      if (points.length) {
        points.push([x(p.clock), ay(p.acc + Math.max(0, p.clock - p.time))]);
        const tone = lit.includes("acc") ? colors.cyan : colors.text;
        ctx.beginPath();
        ctx.moveTo(points[0]![0], aBottom);
        for (const [px, py] of points) ctx.lineTo(px, py);
        ctx.lineTo(points[points.length - 1]![0], aBottom);
        ctx.closePath();
        ctx.globalAlpha = dim("acc") * 0.12;
        ctx.fillStyle = tone;
        ctx.fill();
        ctx.globalAlpha = dim("acc");
        ctx.beginPath();
        points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.strokeStyle = tone;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    const kTop = lane("factor") + 4;
    const kBottom = lane("factor") + LANE_H;
    if (p.blends) {
      ctx.globalAlpha = dim("factor");
      ctx.strokeStyle = colors.lineStrong;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x0, kTop + 0.5);
      ctx.lineTo(x1, kTop + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const f of p.frames) {
        if (!visible(f.time) || f.factor === null) continue;
        const current = f === latest;
        ctx.fillStyle = current ? colors.cyan : rgba(colors.text, 0.7);
        const h = f.factor * (kBottom - kTop);
        ctx.fillRect(Math.round(x(f.time)) - 1, kBottom - h, 2, h);
      }
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }
}
