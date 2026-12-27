import type { Lane, Rail, Wait } from "./lane.ts";
import { ERROR, INK, LINE_STRONG, MONO, MUTED } from "./palette.ts";

export interface Field {
  readonly x0: number;
  readonly width: number;
  readonly from: number;
  readonly to: number;
  readonly server: number;
  readonly proxy: number | null;
  readonly client: number;
  readonly pile: number;
  readonly land: number;
  readonly color: string;
}

const TAU = Math.PI * 2;
const MAX_STEP = 5;
const MAX_RIDERS = 48;
const POST = 1.6;
const NOTCH = 1.1;

export const xAt = (f: Field, t: number): number => f.x0 + ((t - f.from) / (f.to - f.from)) * f.width;

export const railY = (f: Field, rail: Rail): number => (rail === "server" ? f.server : rail === "client" ? f.client : (f.proxy ?? (f.server + f.client) / 2));

export function stepOf(f: Field, lane: Lane, rail: "server" | "proxy", most = MAX_STEP): number {
  const room = rail === "server" ? f.pile : (f.proxy ?? f.server) - f.server - 5;
  return Math.min(most, room / Math.max(1, lane.depth[rail]));
}

const lift = (step: number, level: number) => 3 + level * step;

export const waitY = (f: Field, step: number, wait: Pick<Wait, "rail" | "level">): number => railY(f, wait.rail) - lift(step, wait.level);

function stroke(ctx: CanvasRenderingContext2D, color: string, width: number, alpha: number, trace: () => void, dash: readonly number[] = []): void {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash([...dash]);
  ctx.beginPath();
  trace();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

function fill(ctx: CanvasRenderingContext2D, color: string, alpha: number, trace: () => void): void {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  trace();
  ctx.fill();
  ctx.globalAlpha = 1;
}

export function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.moveTo(x + r, y);
  ctx.arc(x, y, r, 0, TAU);
}

export function drawRails(ctx: CanvasRenderingContext2D, f: Field): void {
  stroke(ctx, LINE_STRONG, 1, 0.75, () => {
    for (const y of [f.server, f.client]) {
      ctx.moveTo(f.x0, y);
      ctx.lineTo(f.x0 + f.width, y);
    }
  });
  if (f.proxy === null) return;
  const y = f.proxy;
  stroke(ctx, LINE_STRONG, 1, 0.9, () => {
    ctx.moveTo(f.x0, y);
    ctx.lineTo(f.x0 + f.width, y);
  }, [2, 3]);
}

function drawBands(ctx: CanvasRenderingContext2D, f: Field, lane: Lane): void {
  const boxes = lane.bands.map((band) => {
    const x = xAt(f, band.from);
    const w = xAt(f, band.to) - x;
    return band.kind === "request" && band.phase === "open" && w > NOTCH * 4 ? { band, x: x + NOTCH, w: w - NOTCH * 2 } : { band, x, w };
  });
  const long = boxes.filter(({ band, w }) => band.phase === "open" && w > POST);
  fill(ctx, f.color, 0.15, () => {
    for (const { x, w } of long) ctx.rect(x, f.server, w, f.client - f.server);
  });
  stroke(ctx, f.color, 1.5, 1, () => {
    for (const { x, w } of long) {
      for (const y of [f.server, f.client]) {
        ctx.moveTo(x, y);
        ctx.lineTo(x + w, y);
      }
    }
  });
  stroke(ctx, f.color, 1, 0.55, () => {
    for (const { x } of long) {
      ctx.moveTo(x, f.server);
      ctx.lineTo(x, f.client);
    }
  });
  const short = boxes.filter(({ band, w }) => band.phase === "open" && w <= POST);
  for (const carried of [false, true]) {
    fill(ctx, f.color, carried ? 1 : 0.5, () => {
      for (const { band, x } of short) if (band.carried === carried) ctx.rect(x - POST / 2, f.server, POST, f.client - f.server);
    });
  }
  stroke(ctx, f.color, 1, 0.8, () => {
    for (const { band, x, w } of boxes) if (band.phase === "dead") ctx.rect(x, f.server, w, f.client - f.server);
  }, [3, 3]);
  stroke(ctx, f.color, 1.5, 0.8, () => {
    for (const { band, x, w } of boxes) {
      if (band.phase !== "dialing" || w < 2) continue;
      ctx.moveTo(x, f.client);
      ctx.lineTo(x + w, f.client);
    }
  }, [1.5, 2.5]);
}

function drawWaits(ctx: CanvasRenderingContext2D, f: Field, lane: Lane): void {
  const steps = { server: stepOf(f, lane, "server"), proxy: stepOf(f, lane, "proxy") };
  for (const rail of ["server", "proxy"] as const) {
    const step = steps[rail];
    const own = lane.waits.filter((w) => w.rail === rail && w.to > f.from && w.from < f.to);
    const width = Math.max(0.8, Math.min(1.5, step * 0.62));
    for (const missed of [false, true]) {
      const color = missed ? ERROR : INK;
      const set = own.filter((w) => w.missed === missed);
      stroke(ctx, color, width, step < 1 ? 0.42 : 0.85, () => {
        for (const w of set) {
          const y = waitY(f, step, w);
          ctx.moveTo(xAt(f, w.from), y);
          ctx.lineTo(xAt(f, w.to), y);
        }
      });
      if (step >= 2.6) {
        fill(ctx, color, 1, () => {
          for (const w of set) dot(ctx, xAt(f, w.from), waitY(f, step, w), 1.7);
        });
      }
    }
  }
}

function drawFalls(ctx: CanvasRenderingContext2D, f: Field, lane: Lane): void {
  const steps = { server: stepOf(f, lane, "server"), proxy: stepOf(f, lane, "proxy"), client: 0 };
  const alpha = Math.max(0.34, 0.95 / (1 + (2 * lane.falls.length) / f.width));
  stroke(ctx, INK, 1.25, alpha, () => {
    for (const fall of lane.falls) {
      const top = fall.level > 0 || steps[fall.from] > 0 ? lift(steps[fall.from], fall.level) : 0;
      ctx.moveTo(xAt(f, fall.sent), railY(f, fall.from) - top);
      ctx.lineTo(xAt(f, fall.got), railY(f, fall.to));
    }
  });
  fill(ctx, INK, Math.min(1, alpha + 0.2), () => {
    for (const fall of lane.falls) if (fall.from === "server" && fall.ids.length === 1 && fall.level === 0) dot(ctx, xAt(f, fall.sent), f.server - 3, 1.7);
  });
  const pitch = Math.min(4, f.land / Math.max(1, lane.batch));
  const size = Math.max(0.7, pitch - 1.1);
  fill(ctx, INK, 0.95, () => {
    for (const fall of lane.falls) {
      if (fall.to !== "client") continue;
      const x = xAt(f, fall.got) - 1.5;
      for (let i = 0; i < fall.ids.length; i += 1) ctx.rect(x, f.client + 3 + i * pitch, 3, size);
    }
  });
}

function drawEnds(ctx: CanvasRenderingContext2D, f: Field, lane: Lane): void {
  stroke(ctx, f.color, 1, 0.9, () => {
    for (const at of lane.empties) dot(ctx, xAt(f, at), f.client + 5, 1.8);
  });
  for (const pass of [{ color: "#121416", width: 4.5 }, { color: ERROR, width: 1.7 }]) {
    stroke(ctx, pass.color, pass.width, 1, () => {
      for (const { at, rail } of lane.crosses) {
        const x = xAt(f, at);
        const y = railY(f, rail);
        ctx.moveTo(x - 3.6, y - 3.6);
        ctx.lineTo(x + 3.6, y + 3.6);
        ctx.moveTo(x + 3.6, y - 3.6);
        ctx.lineTo(x - 3.6, y + 3.6);
      }
    });
  }
}

export function drawPeak(ctx: CanvasRenderingContext2D, f: Field, lane: Lane, reached: number): void {
  const { peak } = lane;
  if (!peak) return;
  const step = stepOf(f, lane, peak.rail);
  ctx.font = `11px ${MONO}`;
  ctx.fillStyle = MUTED;
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  const text = `${peak.count} waiting`;
  const x = Math.max(f.x0 + ctx.measureText(text).width, xAt(f, peak.at));
  if (x > reached) return;
  const y = peak.rail === "server" ? f.server - lift(step, peak.count - 1) - 5 : f.server - 8;
  ctx.fillText(text, x, y);
}

export function drawLane(ctx: CanvasRenderingContext2D, f: Field, lane: Lane): void {
  drawBands(ctx, f, lane);
  drawWaits(ctx, f, lane);
  drawFalls(ctx, f, lane);
  drawEnds(ctx, f, lane);
}

export function drawRiders(ctx: CanvasRenderingContext2D, f: Field, lane: Lane, t: number): void {
  const now = lane.waits.filter((w) => w.from <= t && w.to > t);
  if (now.length === 0 || now.length > MAX_RIDERS) return;
  const steps = { server: stepOf(f, lane, "server"), proxy: stepOf(f, lane, "proxy") };
  const x = xAt(f, t);
  for (const missed of [false, true]) {
    fill(ctx, missed ? ERROR : INK, 1, () => {
      for (const w of now) if (w.missed === missed) dot(ctx, x, waitY(f, steps[w.rail], w), Math.min(2.4, Math.max(1.2, steps[w.rail] * 0.5)));
    });
  }
}
