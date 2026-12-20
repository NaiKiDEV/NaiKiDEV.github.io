import { MAP_PAD, QUERY_H, placeLabels, project } from "./map-layout.ts";
import { palette, setupCanvas, type Palette } from "./palette.ts";
import type { ViewState } from "./scene.ts";

export class MapView {
  readonly canvas: HTMLCanvasElement;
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
    const { width, height } = setupCanvas(this.canvas, this.ctx);
    this.width = width;
    this.height = height;
    this.colors = palette();
  }

  private px(x: number): number {
    return project({ x, y: 0 }, this.width, this.height).x;
  }

  private py(y: number): number {
    return project({ x: 0, y }, this.width, this.height).y;
  }

  draw(v: ViewState): void {
    const { ctx, colors: c } = this;
    const { run } = v;
    const t = v.terms;
    const variant = run.variant;
    ctx.clearRect(0, 0, this.width, this.height);

    ctx.fillStyle = c.rgba(c.text, 0.12);
    const step = 36;
    for (let x = MAP_PAD; x <= this.width - MAP_PAD + 0.5; x += step) {
      for (let y = MAP_PAD; y <= this.height - MAP_PAD + 0.5; y += step) {
        ctx.fillRect(Math.round(x) - 2, Math.round(y), 5, 1);
        ctx.fillRect(Math.round(x), Math.round(y) - 2, 1, 5);
      }
    }

    const qx = this.px(run.question.x);
    const qy = this.py(run.question.y);
    const k = Math.max(1, run.top.length);
    const ranks = new Map(run.top.map((r) => [r.chunk, r.rank]));

    const pointAlpha = t.has("index") || t.has("embedding") ? 0.62 : 0.34;
    variant.xy.forEach((p, i) => {
      if (ranks.has(i)) return;
      ctx.fillStyle = c.rgba(c.text, pointAlpha);
      ctx.beginPath();
      ctx.arc(this.px(p.x), this.py(p.y), 1.9, 0, Math.PI * 2);
      ctx.fill();
    });

    const relW = t.has("relevant") ? 2 : 1.1;
    const ring = (set: ReadonlySet<number>, color: string): void => {
      ctx.strokeStyle = color;
      ctx.lineWidth = relW;
      for (const i of set) {
        const p = variant.xy[i];
        ctx.beginPath();
        ctx.arc(this.px(p.x), this.py(p.y), 5, 0, Math.PI * 2);
        ctx.stroke();
      }
    };
    ring(run.relevant, c.lime);
    ring(run.outdated, c.coral);

    const lines = [...run.top].reverse();
    for (const r of lines) {
      const p = variant.xy[r.chunk];
      const a = 0.85 - (0.5 * (r.rank - 1)) / Math.max(1, k - 1);
      ctx.strokeStyle = c.rgba(c.cyan, t.has("topk") || t.has("similarity") ? Math.min(1, a + 0.15) : a * 0.75);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(qx, qy);
      ctx.lineTo(this.px(p.x), this.py(p.y));
      ctx.stroke();
    }
    ctx.font = `400 10px ${c.mono}`;
    const topPts = run.top.map((r) => ({ x: this.px(variant.xy[r.chunk].x), y: this.py(variant.xy[r.chunk].y) }));
    const otherPts = variant.xy.filter((_, i) => !ranks.has(i)).map((p) => ({ x: this.px(p.x), y: this.py(p.y) }));
    const rankWidths = run.top.map((r) => ctx.measureText(String(r.rank)).width);
    ctx.font = `400 11px ${c.sans}`;
    const label = "query vector";
    const labels = placeLabels({ x: qx, y: qy }, topPts, rankWidths, ctx.measureText(label).width, otherPts, this.width, this.height);
    ctx.font = `400 10px ${c.mono}`;
    for (const r of lines) {
      const p = variant.xy[r.chunk];
      const x = this.px(p.x);
      const y = this.py(p.y);
      ctx.fillStyle = c.cyan;
      ctx.beginPath();
      ctx.arc(x, y, 2.8, 0, Math.PI * 2);
      ctx.fill();
      const box = labels.ranks[r.rank - 1];
      ctx.textBaseline = "top";
      if (box) ctx.fillText(String(r.rank), box.x, box.y);
      ctx.textBaseline = "alphabetic";
      if (t.has("similarity")) {
        const mx = (x + qx) / 2;
        const my = (y + qy) / 2;
        this.tag(r.score.toFixed(2), mx, my, c.cyan);
      }
    }

    if (v.hover !== null && variant.xy[v.hover]) {
      const p = variant.xy[v.hover];
      const x = this.px(p.x);
      const y = this.py(p.y);
      ctx.strokeStyle = c.text;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(qx, qy);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.stroke();
      this.tag(run.similarity[v.hover].toFixed(3), (x + qx) / 2, (y + qy) / 2, c.text);
    }

    const qColor = t.has("query") ? c.cyan : c.text;
    ctx.strokeStyle = qColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(qx - 7, qy);
    ctx.lineTo(qx + 7, qy);
    ctx.moveTo(qx, qy - 7);
    ctx.lineTo(qx, qy + 7);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(qx, qy, 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = `400 11px ${c.sans}`;
    ctx.fillStyle = qColor;
    ctx.textBaseline = "middle";
    ctx.fillText(label, labels.query.x, labels.query.y + QUERY_H / 2);
    ctx.textBaseline = "alphabetic";
  }

  private tag(text: string, x: number, y: number, color: string): void {
    const { ctx, colors: c } = this;
    ctx.font = `400 10px ${c.mono}`;
    const w = ctx.measureText(text).width + 6;
    ctx.fillStyle = c.rgba(c.bg, 0.88);
    ctx.fillRect(x - w / 2, y - 7, w, 13);
    ctx.fillStyle = color;
    ctx.textBaseline = "middle";
    ctx.fillText(text, x - w / 2 + 3, y);
    ctx.textBaseline = "alphabetic";
  }

  hit(clientX: number, clientY: number, v: ViewState): number | null {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: number | null = null;
    let bestD = 10 * 10;
    v.run.variant.xy.forEach((p, i) => {
      const d = (this.px(p.x) - x) ** 2 + (this.py(p.y) - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }
}
