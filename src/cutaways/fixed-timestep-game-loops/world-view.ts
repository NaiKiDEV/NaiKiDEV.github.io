import type { Mark } from "./loop.ts";
import { palette, rgba, type Palette } from "./palette.ts";
import { ANCHOR_X, ANCHOR_Y, BALL_R, H, PUCK_R, W, WALL_X0, WALL_X1, WEIGHT_H, WEIGHT_W, type State } from "./scene.ts";

export interface WorldPaint {
  readonly drawn: State;
  readonly prev: State | null;
  readonly cur: State | null;
  readonly trail: readonly Mark[];
  readonly focus: ReadonlySet<string>;
}

type Body = "ball" | "puck" | "spring";

export class WorldView {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private colors: Palette;
  private scale = 1;
  private ox = 0;
  private oy = 0;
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
    this.scale = Math.min((rect.width - 2) / W, (rect.height - 2) / H);
    this.ox = Math.round((rect.width - W * this.scale) / 2);
    this.oy = Math.round((rect.height - H * this.scale) / 2);
    if (w !== this.canvas.width || h !== this.canvas.height) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.colors = palette();
  }

  private sx(x: number): number {
    return this.ox + x * this.scale;
  }

  private sy(y: number): number {
    return this.oy + (H - y) * this.scale;
  }

  private colorOf(body: Body): string {
    return body === "ball" ? this.colors.text : body === "puck" ? this.colors.accent : this.colors.sand;
  }

  private ball(s: State, stroke: string, fill: string | null, dash: boolean): void {
    const { ctx } = this;
    ctx.setLineDash(dash ? [3, 3] : []);
    ctx.beginPath();
    ctx.arc(this.sx(s.bx), this.sy(s.by), BALL_R * this.scale, 0, Math.PI * 2);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private puck(s: State, stroke: string, fill: string | null, dash: boolean): void {
    const { ctx } = this;
    ctx.setLineDash(dash ? [3, 3] : []);
    ctx.beginPath();
    ctx.arc(this.sx(s.px), this.sy(PUCK_R), PUCK_R * this.scale, 0, Math.PI * 2);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private weight(s: State, stroke: string, fill: string | null, dash: boolean): void {
    const { ctx } = this;
    const x = this.sx(ANCHOR_X - WEIGHT_W / 2);
    const y = this.sy(s.wy + WEIGHT_H / 2);
    ctx.setLineDash(dash ? [3, 3] : []);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, WEIGHT_W * this.scale, WEIGHT_H * this.scale);
    }
    ctx.strokeStyle = stroke;
    ctx.strokeRect(x, y, WEIGHT_W * this.scale, WEIGHT_H * this.scale);
    ctx.setLineDash([]);
  }

  private spring(s: State, color: string): void {
    const { ctx } = this;
    const top = ANCHOR_Y;
    const bottom = s.wy + WEIGHT_H / 2;
    const coils = 14;
    const half = 0.28;
    const lead = 0.25;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(this.sx(ANCHOR_X), this.sy(top));
    const span = top - bottom;
    const a = top - Math.min(lead, Math.abs(span) / 4) * Math.sign(span || 1);
    const b = bottom + Math.min(lead, Math.abs(span) / 4) * Math.sign(span || 1);
    ctx.lineTo(this.sx(ANCHOR_X), this.sy(a));
    for (let i = 1; i < coils; i++) {
      const y = a + ((b - a) * i) / coils;
      ctx.lineTo(this.sx(ANCHOR_X + (i % 2 ? half : -half)), this.sy(y));
    }
    ctx.lineTo(this.sx(ANCHOR_X), this.sy(b));
    ctx.lineTo(this.sx(ANCHOR_X), this.sy(bottom));
    ctx.stroke();
  }

  draw(p: WorldPaint): void {
    const { ctx, colors } = this;
    const s = this.scale;
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.ox, this.oy, W * s, H * s);
    ctx.clip();

    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < W; x++) {
      ctx.moveTo(Math.round(this.sx(x)) + 0.5, this.oy);
      ctx.lineTo(Math.round(this.sx(x)) + 0.5, this.oy + H * s);
    }
    for (let y = 1; y < H; y++) {
      ctx.moveTo(this.ox, Math.round(this.sy(y)) + 0.5);
      ctx.lineTo(this.ox + W * s, Math.round(this.sy(y)) + 0.5);
    }
    ctx.stroke();

    const bodies = ["ball", "puck", "spring"] as const;
    const focusBodies = bodies.filter((b) => p.focus.has(b));
    const focusWall = p.focus.has("wall");
    const any = focusBodies.length > 0 || focusWall;
    const alpha = (b: Body): number => (!any || focusBodies.includes(b) ? 1 : 0.25);

    ctx.globalAlpha = !any || focusWall ? 1 : 0.35;
    ctx.fillStyle = focusWall ? colors.cyan : colors.muted;
    ctx.fillRect(this.sx(WALL_X0), this.oy, Math.max(1.5, (WALL_X1 - WALL_X0) * s), H * s);
    ctx.globalAlpha = 1;

    ctx.strokeStyle = colors.lineStrong;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(this.sx(ANCHOR_X - 0.5), this.sy(ANCHOR_Y) + 1);
    ctx.lineTo(this.sx(ANCHOR_X + 0.5), this.sy(ANCHOR_Y) + 1);
    ctx.stroke();

    const trailOn = p.focus.has("trail");
    const n = p.trail.length;
    for (let i = 0; i < n; i++) {
      const m = p.trail[i]!;
      const age = (i + 1) / n;
      const base = (trailOn ? 0.85 : 0.5) * (0.25 + 0.75 * age);
      const dot = trailOn ? 2.6 : 2;
      for (const b of bodies) {
        ctx.globalAlpha = base * alpha(b);
        ctx.fillStyle = trailOn ? colors.cyan : this.colorOf(b);
        const x = b === "ball" ? m.state.bx : b === "puck" ? m.state.px : ANCHOR_X;
        const y = b === "ball" ? m.state.by : b === "puck" ? PUCK_R : m.state.wy;
        ctx.fillRect(this.sx(x) - dot / 2, this.sy(y) - dot / 2, dot, dot);
      }
    }
    ctx.globalAlpha = 1;

    ctx.lineWidth = 1.2;
    if (p.prev && p.cur) {
      const statesOn = p.focus.has("states");
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = statesOn ? 1 : 0.75;
      const c = colors.cyan;
      this.ball(p.prev, c, null, true);
      this.puck(p.prev, c, null, true);
      this.weight(p.prev, c, null, true);
      this.ball(p.cur, c, null, false);
      this.puck(p.cur, c, null, false);
      this.weight(p.cur, c, null, false);
      ctx.globalAlpha = 1;
    }

    const d = p.drawn;
    ctx.lineWidth = 1.1;
    ctx.globalAlpha = alpha("spring");
    this.spring(d, colors.sand);
    this.weight(d, colors.sand, rgba(colors.sand, 0.22), false);
    ctx.globalAlpha = alpha("ball");
    this.ball(d, colors.text, rgba(colors.text, 0.18), false);
    ctx.globalAlpha = alpha("puck");
    this.puck(d, colors.accent, rgba(colors.accent, 0.55), false);
    ctx.globalAlpha = 1;

    ctx.restore();
    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 1;
    ctx.strokeRect(this.ox + 0.5, this.oy + 0.5, Math.round(W * s) - 1, Math.round(H * s) - 1);
  }
}
