import { lattice, toEncoded, toLinear, touchCoverage, type Grid } from "./halftone.ts";
import { drawWith } from "./mistakes.ts";
import { cornersOf, sizerFor, traceCorners } from "./outline.ts";
import { ACCENT, ERROR, INK, LINE, LINE_STRONG, MUTED, PAPER, hatch, outlineRect, type Rect } from "./paint.ts";
import type { Scene } from "./stage-draw.ts";

export type Point = readonly [asked: number, drawn: number];

export interface PlotLayout {
  readonly box: Rect;
  readonly wedge: Rect;
  readonly wide: boolean;
}

const LABELS = '12px "IBM Plex Sans Variable", system-ui, sans-serif';
const NUMBERS = '12px "IBM Plex Mono", monospace';
const LEFT = 20;
const FOOT = 18;
const VISIBLE_GAP = 0.03;
const WEDGE_SIZES = 48;

export function plotLayout(width: number, height: number): PlotLayout {
  const strip = height > 120 ? 22 : 12;
  const box = { x: LEFT, y: 1, width: width - LEFT - 1, height: height - FOOT - strip - 5 };
  return { box, wedge: { x: box.x, y: box.y + box.height + 4, width: box.width, height: strip }, wide: width > 220 };
}

function trace(points: readonly Point[], { x, y, width, height }: Rect): Path2D {
  const path = new Path2D();
  points.forEach(([asked, drawn], k) => {
    const px = x + asked * width;
    const py = y + (1 - drawn) * height;
    if (k === 0) path.moveTo(px, py);
    else path.lineTo(px, py);
  });
  return path;
}

function drawWedge(ctx: CanvasRenderingContext2D, wedge: Rect, scene: Scene): void {
  const { frame, shape, settled } = scene;
  const mistake = scene.mistake === "no-diagonal" ? null : scene.mistake;
  const rows = wedge.height > 16 ? 3 : 2;
  const grid: Grid = { width: wedge.width, height: wedge.height, cell: wedge.height / rows, angle: frame.angle, shape };
  ctx.save();
  ctx.fillStyle = PAPER;
  ctx.fillRect(wedge.x, wedge.y, wedge.width, wedge.height);
  ctx.beginPath();
  ctx.rect(wedge.x, wedge.y, wedge.width, wedge.height);
  ctx.clip();
  ctx.translate(wedge.x, wedge.y);
  ctx.fillStyle = INK;
  const coverageAt = (x: number) => Math.min(Math.max(x / wedge.width, 0), 1);
  if (settled || mistake === "no-moveto") {
    const asked = mistake === "gamma" ? (x: number) => toEncoded(coverageAt(x)) : coverageAt;
    drawWith(ctx, grid, asked, mistake);
  } else {
    const solve = sizerFor(frame.outline);
    const sizes = Array.from({ length: WEDGE_SIZES + 1 }, (_, k) => solve(k / WEDGE_SIZES));
    const corners = cornersOf(frame.outline, frame.angle * frame.turn);
    ctx.beginPath();
    for (const { x, y } of lattice(grid)) {
      const size = (sizes[Math.round(coverageAt(x) * WEDGE_SIZES)] ?? 0) * grid.cell * frame.ratio;
      if (size > 0) traceCorners(ctx, corners, x, y, size);
    }
    ctx.fill();
  }
  ctx.restore();
  outlineRect(ctx, wedge, LINE);
}

function drawGap(ctx: CanvasRenderingContext2D, curve: readonly Point[], box: Rect): void {
  if (!curve.some(([asked, drawn]) => Math.abs(drawn - asked) > VISIBLE_GAP)) return;
  const area = trace(curve, box);
  for (let k = curve.length - 1; k >= 0; k--) {
    const asked = curve[k]?.[0] ?? 0;
    area.lineTo(box.x + asked * box.width, box.y + (1 - asked) * box.height);
  }
  area.closePath();
  ctx.globalAlpha = 0.75;
  ctx.fillStyle = hatch(ctx, ERROR);
  ctx.fill(area);
  ctx.globalAlpha = 1;
}

function drawCurve(ctx: CanvasRenderingContext2D, curve: readonly Point[], box: Rect, knee: number, focus: string | null): void {
  ctx.lineJoin = "round";
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.75;
  const split = focus === "sqrt" || focus === "overlap";
  if (!split) {
    ctx.stroke(trace(curve, box));
    return;
  }
  const below = curve.filter(([asked]) => asked <= knee + 1e-9);
  const above = curve.filter(([asked]) => asked >= knee - 0.03);
  for (const [points, on] of [
    [below, focus === "sqrt"],
    [above, focus === "overlap"],
  ] as const) {
    ctx.strokeStyle = on ? ACCENT : LINE_STRONG;
    ctx.lineWidth = on ? 3 : 1.75;
    ctx.stroke(trace(points, box));
  }
}

function drawKnee(ctx: CanvasRenderingContext2D, layout: PlotLayout, knee: number, focus: string | null): void {
  if (knee >= 1) return;
  const { box, wedge, wide } = layout;
  const on = focus === "knee";
  const x = Math.round(box.x + knee * box.width) + 0.5;
  ctx.strokeStyle = on ? ACCENT : LINE_STRONG;
  ctx.lineWidth = on ? 1.5 : 1;
  ctx.setLineDash(on ? [] : [2, 3]);
  ctx.beginPath();
  ctx.moveTo(x, box.y);
  ctx.lineTo(x, wedge.y + wedge.height);
  ctx.stroke();
  ctx.setLineDash([]);
  if (!wide) return;
  ctx.font = LABELS;
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = on ? ACCENT : MUTED;
  ctx.fillText("dots touch", x - 6, box.y + box.height - 7);
}

function drawNow(ctx: CanvasRenderingContext2D, box: Rect, asked: number, drawn: number): void {
  const x = box.x + asked * box.width;
  const ideal = box.y + (1 - asked) * box.height;
  const real = box.y + (1 - drawn) * box.height;
  ctx.strokeStyle = LINE_STRONG;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(Math.round(x) + 0.5, box.y + box.height);
  ctx.lineTo(Math.round(x) + 0.5, Math.max(ideal, real));
  ctx.stroke();
  if (Math.abs(drawn - asked) > VISIBLE_GAP) {
    ctx.strokeStyle = ERROR;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, ideal);
    ctx.lineTo(x, real);
    ctx.stroke();
  }
  ctx.fillStyle = PAPER;
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, real, 4, 0, 2 * Math.PI);
  ctx.fill();
  ctx.stroke();
}

function drawAxes(ctx: CanvasRenderingContext2D, layout: PlotLayout): void {
  const { box, wedge, wide } = layout;
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const share of wide ? [0.25, 0.5, 0.75] : [0.5]) {
    const x = Math.round(box.x + share * box.width) + 0.5;
    const y = Math.round(box.y + share * box.height) + 0.5;
    ctx.moveTo(x, box.y);
    ctx.lineTo(x, box.y + box.height);
    ctx.moveTo(box.x, y);
    ctx.lineTo(box.x + box.width, y);
  }
  ctx.stroke();
  ctx.strokeStyle = MUTED;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(box.x, box.y + box.height);
  ctx.lineTo(box.x + box.width, box.y);
  ctx.stroke();
  ctx.setLineDash([]);
  outlineRect(ctx, box, LINE_STRONG);

  const base = wedge.y + wedge.height + 14;
  ctx.fillStyle = MUTED;
  ctx.textBaseline = "alphabetic";
  if (wide) {
    ctx.font = NUMBERS;
    ctx.textAlign = "left";
    ctx.fillText("0%", box.x, base);
    ctx.textAlign = "right";
    ctx.fillText("100%", box.x + box.width, base);
  }
  ctx.font = LABELS;
  ctx.textAlign = "center";
  ctx.fillText("asked", box.x + box.width / 2, base);
  ctx.save();
  ctx.translate(12, box.y + box.height / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("drawn", 0, 0);
  ctx.restore();
}

export function drawPlot(ctx: CanvasRenderingContext2D, layout: PlotLayout, scene: Scene, curve: readonly Point[]): void {
  const { frame, shape, focus } = scene;
  const knee = touchCoverage(shape);
  drawAxes(ctx, layout);
  drawGap(ctx, curve, layout.box);
  drawWedge(ctx, layout.wedge, scene);
  drawKnee(ctx, layout, knee, focus);
  if (curve.length > 1) drawCurve(ctx, curve, layout.box, knee, focus);
  drawNow(ctx, layout.box, toLinear(frame.tone), frame.drawn);
}
