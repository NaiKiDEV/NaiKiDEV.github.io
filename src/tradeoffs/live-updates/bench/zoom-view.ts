import { RUN_MS } from "../model/constants.ts";
import type { Trace } from "../model/log.ts";
import type { Plan } from "../model/plan.ts";
import type { Lane, Rail } from "./lane.ts";
import { dot, railY, stepOf, waitY, xAt, type Field } from "./lane-view.ts";
import { ERROR, GROUND, INK, LINE, LINE_STRONG, MUTED } from "./palette.ts";
import { drawLabels, farRail, FONT, ID_STEP } from "./zoom-labels.ts";

export interface Scene {
  readonly request: string;
  readonly trace: Trace;
  readonly plan: Plan;
  readonly lane: Lane;
}

interface Leg {
  readonly t0: number;
  readonly t1: number;
  readonly from: Rail;
  readonly to: Rail;
  readonly lost: boolean;
  readonly cargo: boolean;
}

type Ctx = CanvasRenderingContext2D;

export function legsOf({ trace }: Scene): readonly Leg[] {
  return trace.hops.flatMap((hop): readonly Leg[] => {
    const wire = hop.wire === null ? undefined : trace.wires[hop.wire];
    const far = farRail(hop, wire);
    const near: Rail = hop.dir === "up" ? "client" : wire?.outcome === "refused" ? "proxy" : "server";
    const cargo = hop.change !== null || hop.note === "changes";
    if (hop.held !== null) {
      const first: Leg = { t0: hop.sent, t1: hop.held, from: "server", to: "proxy", lost: false, cargo };
      return hop.got === null ? [first] : [first, { t0: hop.got, t1: hop.got, from: "proxy", to: "client", lost: false, cargo }];
    }
    if (hop.got === null) return [{ t0: hop.sent, t1: hop.sent + 30, from: near, to: "proxy", lost: true, cargo }];
    return [{ t0: hop.sent, t1: hop.got, from: near, to: far, lost: false, cargo }];
  });
}

const shown = (f: Field, a: number, b: number) => b >= f.from && a <= f.to;

function paint(ctx: Ctx, color: string, width: number, alpha: number, dash: readonly number[], trace: () => void, filled = false): void {
  ctx.globalAlpha = alpha;
  ctx.setLineDash([...dash]);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.beginPath();
  trace();
  if (filled) ctx.fill();
  else ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

function hatch(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  paint(ctx, ERROR, 1, 0.2, [], () => {
    for (let d = -h; d < w; d += 8) {
      ctx.moveTo(x + d, y + h);
      ctx.lineTo(x + d + h, y);
    }
  });
  ctx.restore();
}

const TICKS_MS = [200, 500, 1_000, 2_000, 5_000, 10_000];

export function drawGround(ctx: Ctx, f: Field, { plan }: Scene, bottom: number): void {
  const right = f.x0 + f.width;
  const clampX = (t: number) => Math.max(f.x0, Math.min(right, xAt(f, t)));
  ctx.font = FONT;
  ctx.textBaseline = "alphabetic";
  for (const outage of plan.outages) {
    if (!shown(f, outage.start, outage.end)) continue;
    const x = clampX(outage.start);
    const w = clampX(outage.end) - x;
    hatch(ctx, x, 0, w, bottom);
    paint(ctx, ERROR, 1, 0.5, [], () => {
      for (const t of [outage.start, outage.end]) {
        if (t < f.from || t > f.to) continue;
        ctx.moveTo(xAt(f, t), 0);
        ctx.lineTo(xAt(f, t), bottom);
      }
    });
    if (w > 54) {
      ctx.fillStyle = GROUND;
      ctx.fillRect(x + 1, 0, 52, 15);
      ctx.fillStyle = ERROR;
      ctx.textAlign = "left";
      ctx.fillText("offline", x + 4, 11);
    }
  }
  const { hidden } = plan;
  if (hidden && shown(f, hidden.start, hidden.end)) {
    const x = clampX(hidden.start);
    const end = clampX(hidden.end);
    ctx.fillStyle = "rgb(236 232 223 / 0.035)";
    ctx.fillRect(x, 0, end - x, bottom);
    paint(ctx, LINE_STRONG, 1, 1, [3, 3], () => {
      for (const t of [hidden.start, hidden.end]) {
        if (t < f.from || t > f.to) continue;
        ctx.moveTo(xAt(f, t), 0);
        ctx.lineTo(xAt(f, t), bottom);
      }
    });
    if (end - x > 80) {
      ctx.fillStyle = MUTED;
      ctx.textAlign = "right";
      ctx.fillText("tab hidden", end - 5, 11);
    }
  }
  ctx.fillStyle = MUTED;
  for (const rail of ["server", "proxy", "client"] as const) {
    if (rail === "proxy" && f.proxy === null) continue;
    const y = railY(f, rail);
    paint(ctx, LINE_STRONG, 1, 1, rail === "proxy" ? [2, 3] : [], () => {
      ctx.moveTo(f.x0, y);
      ctx.lineTo(right, y);
    });
    ctx.textAlign = "right";
    ctx.fillStyle = MUTED;
    ctx.fillText(rail, f.x0 - 8, y + 4);
  }
  paint(ctx, LINE, 1, 1, [], () => {
    ctx.moveTo(f.x0, bottom + 0.5);
    ctx.lineTo(right, bottom + 0.5);
  });
  const span = f.to - f.from;
  const every = TICKS_MS.find((ms) => (ms / span) * f.width >= 62) ?? 10_000;
  for (let t = Math.ceil(f.from / every) * every; t <= f.to; t += every) {
    const x = xAt(f, t);
    paint(ctx, LINE_STRONG, 1, 1, [], () => {
      ctx.moveTo(Math.round(x) + 0.5, bottom);
      ctx.lineTo(Math.round(x) + 0.5, bottom + 5);
    });
    const text = `${every < 1_000 ? (t / 1000).toFixed(1) : t / 1000} s`;
    const half = ctx.measureText(text).width / 2;
    ctx.fillStyle = MUTED;
    ctx.textAlign = "center";
    ctx.fillText(text, Math.max(f.x0 + half, Math.min(right - half, x)), bottom + 18);
  }
}

function drawConnections(ctx: Ctx, f: Field, { trace, lane }: Scene): void {
  const conns = new Map(trace.conns.map((c) => [c.id, c]));
  trace.wires.forEach((wire, index) => {
    const end = wire.end ?? RUN_MS + 1;
    if (!shown(f, wire.start, end)) return;
    const hops = trace.hops.filter((h) => h.wire === index);
    const asked = hops.find((h) => h.note === "ask")?.got ?? null;
    const answer = wire.kind === "request" ? hops.find((h) => h.dir === "down" && h.got === wire.end) : undefined;
    const top = wire.outcome === "refused" ? railY(f, "proxy") : f.server;
    for (const band of lane.bands.filter((b) => b.wire === index)) {
      if (band.phase === "dialing") {
        paint(ctx, f.color, 1.5, 0.9, [1.5, 3], () => {
          ctx.moveTo(xAt(f, band.from), f.client);
          ctx.lineTo(xAt(f, band.to), f.client);
        });
      } else if (band.phase === "dead") {
        paint(ctx, f.color, 1.2, 0.85, [4, 4], () => {
          ctx.rect(xAt(f, band.from), f.server, xAt(f, band.to) - xAt(f, band.from), f.client - f.server);
        });
      } else {
        const left = xAt(f, band.from);
        const closed = wire.outcome === "cut" && wire.conn !== null ? (conns.get(wire.conn)?.closed ?? band.to) : null;
        const outline: readonly (readonly [number, number])[] = [
          [left, f.client],
          [asked === null ? left : xAt(f, asked), top],
          [xAt(f, closed ?? answer?.sent ?? band.to), top],
          ...(closed === null ? [] : [[xAt(f, closed), railY(f, "proxy")] as const]),
          [xAt(f, band.to), f.client],
        ];
        const run = () => outline.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        paint(ctx, f.color, 1, 0.15, [], run, true);
        paint(ctx, f.color, 1.5, 1, [], () => {
          ctx.moveTo(outline[1][0], outline[1][1]);
          ctx.lineTo(outline[2][0], outline[2][1]);
          ctx.moveTo(left, f.client);
          ctx.lineTo(xAt(f, band.to), f.client);
        });
      }
    }
  });
}

function arrow(ctx: Ctx, x0: number, y0: number, x1: number, y1: number): void {
  const length = Math.hypot(x1 - x0, y1 - y0) || 1;
  const ux = (x1 - x0) / length;
  const uy = (y1 - y0) / length;
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - ux * 7 - uy * 3.2, y1 - uy * 7 + ux * 3.2);
  ctx.lineTo(x1 - ux * 7 + uy * 3.2, y1 - uy * 7 - ux * 3.2);
  ctx.closePath();
}

const legLine = (f: Field, leg: Leg) => [xAt(f, leg.t0), railY(f, leg.from), xAt(f, leg.t1), railY(f, leg.to)] as const;

function drawLegs(ctx: Ctx, f: Field, legs: readonly Leg[]): void {
  const seen = legs.filter((leg) => shown(f, leg.t0, leg.t1));
  for (const cargo of [false, true]) {
    const set = seen.filter((leg) => leg.cargo === cargo && !leg.lost).map((leg) => legLine(f, leg));
    const color = cargo ? INK : f.color;
    const heads = set.length * 9 < f.width;
    paint(ctx, color, cargo ? 1.6 : 1.4, heads ? 1 : 0.6, [], () => {
      for (const [x0, y0, x1, y1] of set) {
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
    });
    if (heads) paint(ctx, color, 1, 1, [], () => set.forEach((line) => arrow(ctx, ...line)), true);
  }
  const lost = seen.filter((leg) => leg.lost).map((leg) => legLine(f, leg));
  paint(ctx, ERROR, 1.3, 0.9, [2, 2], () => {
    for (const [x0, y0, x1, y1] of lost) {
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    }
  });
}

function drawWaiting(ctx: Ctx, f: Field, lane: Lane): void {
  for (const rail of ["server", "proxy"] as const) {
    const step = stepOf(f, lane, rail, ID_STEP);
    const set = lane.waits.filter((w) => w.rail === rail && shown(f, w.from, w.to));
    for (const missed of [false, true]) {
      const own = set.filter((w) => w.missed === missed);
      const color = missed ? ERROR : INK;
      paint(ctx, color, Math.max(0.9, Math.min(1.6, step * 0.4)), step < 1.5 ? 0.5 : 0.95, [], () => {
        for (const w of own) {
          ctx.moveTo(xAt(f, w.from), waitY(f, step, w));
          ctx.lineTo(xAt(f, w.to), waitY(f, step, w));
        }
      });
      if (step < 2.4) continue;
      paint(ctx, color, 1, 1, [], () => own.forEach((w) => dot(ctx, xAt(f, w.from), waitY(f, step, w), Math.min(2.3, step * 0.45))), true);
    }
  }
}

function drawLandings(ctx: Ctx, f: Field, lane: Lane): void {
  const step = stepOf(f, lane, "server", ID_STEP);
  const set = lane.falls.filter((fall) => fall.to === "client" && shown(f, fall.sent, fall.got));
  const pitch = Math.min(5, f.land / Math.max(1, ...set.map((fall) => fall.ids.length)));
  paint(ctx, INK, 1, 1, [], () => {
    for (const fall of set) for (let i = 0; i < fall.ids.length; i += 1) ctx.rect(xAt(f, fall.got) - 2, f.client + 5 + i * pitch, 4, Math.max(0.8, pitch - 1.2));
  }, true);
  const rising = lane.falls.filter((fall) => fall.from === "server" && shown(f, fall.sent, fall.got));
  paint(ctx, INK, 1.6, 0.95, [], () => {
    for (const fall of rising) {
      ctx.moveTo(xAt(f, fall.sent), f.server);
      ctx.lineTo(xAt(f, fall.sent), waitY(f, step, { rail: "server", level: fall.level }));
    }
  });
  paint(ctx, INK, 1, 1, [], () => {
    for (const fall of rising) if (fall.level === 0 && fall.ids.length === 1) dot(ctx, xAt(f, fall.sent), waitY(f, step, { rail: "server", level: 0 }), 2.3);
  }, true);
}

function drawCrosses(ctx: Ctx, f: Field, lane: Lane): void {
  const set = lane.crosses.filter(({ at }) => at >= f.from && at <= f.to);
  for (const [color, width] of [[GROUND, 6], [ERROR, 2]] as const) {
    paint(ctx, color, width, 1, [], () => {
      for (const { at, rail } of set) {
        const x = xAt(f, at);
        const y = railY(f, rail);
        ctx.moveTo(x - 5, y - 5);
        ctx.lineTo(x + 5, y + 5);
        ctx.moveTo(x + 5, y - 5);
        ctx.lineTo(x - 5, y + 5);
      }
    });
  }
}

export function drawScene(ctx: Ctx, f: Field, scene: Scene, bottom: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(f.x0, 0, f.width, bottom);
  ctx.clip();
  drawConnections(ctx, f, scene);
  drawLegs(ctx, f, legsOf(scene));
  drawWaiting(ctx, f, scene.lane);
  drawLandings(ctx, f, scene.lane);
  drawCrosses(ctx, f, scene.lane);
  drawLabels(ctx, f, scene);
  ctx.restore();
}

export function drawTravellers(ctx: Ctx, f: Field, { lane }: Scene, legs: readonly Leg[], t: number): void {
  const x = xAt(f, t);
  for (const leg of legs) {
    if (leg.t0 > t || leg.t1 < t || leg.t1 === leg.t0) continue;
    const share = (t - leg.t0) / (leg.t1 - leg.t0);
    const y = railY(f, leg.from) + (railY(f, leg.to) - railY(f, leg.from)) * share;
    paint(ctx, leg.lost ? ERROR : leg.cargo ? INK : f.color, 1, 1, [], () => dot(ctx, x, y, 3.6), true);
  }
  for (const w of lane.waits) {
    if (w.from > t || w.to < t) continue;
    const step = stepOf(f, lane, w.rail, ID_STEP);
    if (step >= 2.4) paint(ctx, w.missed ? ERROR : INK, 1, 1, [], () => dot(ctx, x, waitY(f, step, w), 2.8), true);
  }
}
