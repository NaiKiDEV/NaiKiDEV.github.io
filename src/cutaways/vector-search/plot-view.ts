import type { Dot } from "./lab.ts";
import { rgba } from "./palette.ts";
import { Sheet, lit, type Focus } from "./sheet.ts";

export interface Line {
  readonly label: string;
  readonly dots: readonly Dot[] | null;
}

export interface PlotPaint {
  readonly line: Line;
  readonly joined: boolean;
  readonly names: ReadonlyMap<string, string>;
  readonly current: string;
  readonly others: readonly Line[];
  readonly floor: number;
  readonly queries: number;
  readonly focus: Focus;
}

const LOW = 20;
const HIGH = 1650;
const TICKS = [30, 100, 300, 1000];

interface Span {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

export class PlotView {
  private readonly sheet: Sheet;

  constructor(canvas: HTMLCanvasElement) {
    this.sheet = new Sheet(canvas);
  }

  resize(): void {
    const rect = this.sheet.canvas.getBoundingClientRect();
    this.sheet.resize(rect.width, rect.height);
  }

  draw(p: PlotPaint): void {
    const { sheet } = this;
    const { ctx, colors, width, height } = sheet;
    sheet.clear();
    if (width < 40) return;
    const top = 21;
    const bottom = height - 19;
    const left = 34;
    const right = width - 6;
    const x = (n: number): number => left + ((Math.log(n) - Math.log(LOW)) / (Math.log(HIGH) - Math.log(LOW))) * (right - left);
    const y = (r: number): number => bottom - ((Math.max(p.floor, r) - p.floor) / (1 - p.floor)) * (bottom - top);
    const taken: Span[] = [];

    sheet.text(`Recall, average of ${p.queries} queries`, 0, 10, p.focus.has("recall") ? colors.query : colors.muted);
    ctx.lineWidth = 1;
    for (const r of [1, (1 + p.floor) / 2, p.floor]) {
      const at = Math.round(y(r)) + 0.5;
      ctx.strokeStyle = r === p.floor ? colors.lineStrong : colors.line;
      ctx.beginPath();
      ctx.moveTo(left, at);
      ctx.lineTo(right, at);
      ctx.stroke();
      sheet.text(String(Number(r.toFixed(2))), left - 7, at + 4, colors.muted, "right", "mono");
    }
    for (const t of TICKS) {
      const at = Math.round(x(t)) + 0.5;
      ctx.strokeStyle = colors.grid;
      ctx.beginPath();
      ctx.moveTo(at, top);
      ctx.lineTo(at, bottom);
      ctx.stroke();
      ctx.strokeStyle = colors.lineStrong;
      ctx.beginPath();
      ctx.moveTo(at, bottom);
      ctx.lineTo(at, bottom + 3);
      ctx.stroke();
      sheet.text(t.toLocaleString("en-US"), at, bottom + 15, colors.muted, "center", "mono");
    }
    sheet.text("Distances computed", right, 10, colors.muted, "right");

    const place = (value: string, px: number, py: number, tone: string, must: boolean): void => {
      ctx.font = `11.5px ${colors.sans}`;
      const w = ctx.measureText(value).width;
      const spots: readonly (readonly [number, number])[] = [
        [px + 8, py + 18],
        [px + 10, py + 4],
        [px - w - 9, py + 4],
        [px - w - 8, py + 18],
        [px + 8, py - 7],
        [px - w - 8, py - 7],
        [px - w / 2, py + 23],
        [px - w / 2, py + 37],
      ];
      const free = spots.find(([sx, sy]) => {
        const b = { x0: sx - 3, x1: sx + w + 3, y0: sy - 11, y1: sy + 4 };
        return b.x0 >= left - 2 && b.x1 <= right + 2 && b.y1 <= bottom + 1 && b.y0 >= top - 9 && !taken.some((t) => b.x0 < t.x1 && b.x1 > t.x0 && b.y0 < t.y1 && b.y1 > t.y0);
      });
      const held = spots.find(([sx, sy]) => sx >= left && sx + w <= right && sy <= bottom);
      const spot = free ?? (must ? (held ?? spots[1]!) : null);
      if (!spot) return;
      taken.push({ x0: spot[0] - 3, x1: spot[0] + w + 3, y0: spot[1] - 11, y1: spot[1] + 4 });
      ctx.clearRect(spot[0] - 2, spot[1] - 10, w + 4, 13);
      sheet.text(value, spot[0], spot[1], tone);
    };

    const occupy = (dots: readonly Dot[], joined: boolean): void => {
      dots.forEach((d, i) => {
        const dx = x(d.distances);
        const dy = y(d.recall);
        taken.push({ x0: dx - 4, x1: dx + 4, y0: dy - 4, y1: dy + 4 });
        const next = dots[i + 1];
        if (!joined || !next) return;
        for (let s = 1; s < 8; s++) {
          const mx = dx + ((x(next.distances) - dx) * s) / 8;
          const my = dy + ((y(next.recall) - dy) * s) / 8;
          taken.push({ x0: mx - 2, x1: mx + 2, y0: my - 2, y1: my + 2 });
        }
      });
    };

    const stroke = (dots: readonly Dot[]): void => {
      ctx.beginPath();
      dots.forEach((d, i) => (i ? ctx.lineTo(x(d.distances), y(d.recall)) : ctx.moveTo(x(d.distances), y(d.recall))));
      ctx.stroke();
    };

    const others = p.others.filter((o) => o.dots);
    for (const o of others) occupy(o.dots!, true);
    if (p.line.dots) occupy(p.line.dots, p.joined);

    ctx.globalAlpha = 0.6 * lit(p.focus, "recall");
    for (const o of others) {
      ctx.strokeStyle = colors.muted;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      stroke(o.dots!);
      ctx.setLineDash([]);
      ctx.fillStyle = colors.muted;
      for (const d of o.dots!) sheet.dot(x(d.distances), y(d.recall), 1.5);
    }
    ctx.globalAlpha = 1;

    const dots = p.line.dots;
    if (dots) {
      const now = dots.find((d) => d.id === p.current);
      ctx.strokeStyle = colors.text;
      ctx.lineWidth = 1.5;
      if (p.joined) stroke(dots);
      ctx.fillStyle = colors.text;
      for (const d of dots) sheet.dot(x(d.distances), y(d.recall), 2.4);
      if (now) {
        const nx = x(now.distances);
        const ny = y(now.recall);
        ctx.strokeStyle = rgba(colors.query, 0.6);
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(Math.round(nx) + 0.5, ny);
        ctx.lineTo(Math.round(nx) + 0.5, bottom);
        ctx.moveTo(left, Math.round(ny) + 0.5);
        ctx.lineTo(nx, Math.round(ny) + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = colors.query;
        sheet.dot(nx, ny, 3.2);
        ctx.strokeStyle = colors.query;
        ctx.lineWidth = 1.2;
        sheet.ring(nx, ny, 6);
        taken.push({ x0: nx - 8, x1: nx + 8, y0: ny - 8, y1: ny + 8 });
        taken.push({ x0: nx - 2, x1: nx + 2, y0: ny, y1: bottom });
        taken.push({ x0: left, x1: nx, y0: ny - 2, y1: ny + 2 });
      }
      if (p.joined) {
        const first = dots[0]!;
        place(p.line.label, x(first.distances), y(first.recall), colors.text, true);
      } else {
        if (now) place(p.names.get(now.id) ?? "", x(now.distances), y(now.recall), colors.query, true);
        const named = new Set<Dot>();
        for (const d of dots) {
          if (d === now || named.has(d)) continue;
          const near = dots.filter((o) => o !== now && !named.has(o) && Math.hypot(x(o.distances) - x(d.distances), y(o.recall) - y(d.recall)) < 12);
          near.forEach((o) => named.add(o));
          const names = near.map((o, i) => (i ? (p.names.get(o.id) ?? "").toLowerCase() : (p.names.get(o.id) ?? "")));
          place(names.join(" and "), x(d.distances), y(d.recall), colors.text, false);
        }
      }
    }
    for (const o of others) {
      const at = o.dots![0]!;
      place(o.label, x(at.distances), y(at.recall), colors.muted, false);
    }
  }
}
