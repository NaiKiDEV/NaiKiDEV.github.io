import { dotSize, toLinear } from "./halftone.ts";
import type { Reading, Screen } from "./image-model.ts";
import { drawLoupe, fieldAround } from "./loupe.ts";
import { sizeRule } from "./mistakes.ts";
import { OUTLINE, cornersOf, traceCorners } from "./outline.ts";
import { ACCENT, ERROR, INK, LINE, LINE_STRONG, MUTED, PAPER, cased, outlineRect, type Rect } from "./paint.ts";
import { percent } from "./ui.ts";

const GAP = 12;
const CAPTION = 38;
const LABEL = '12px "IBM Plex Sans Variable", system-ui, sans-serif';
const VALUE = '12px "IBM Plex Mono", monospace';
const CELLS_IN_LOUPE = 1.7;

export interface ImageLayout {
  readonly source: Rect;
  readonly halftone: Rect;
  readonly panels: readonly [patch: Rect, average: Rect, light: Rect, dot: Rect];
}

export function imageLayout(width: number, height: number): ImageLayout {
  const stacked = width < 460;
  const pictureW = stacked ? width : Math.round((width - GAP) / 2);
  const pictureH = Math.round((pictureW * 2) / 3);
  const gap = stacked ? 18 : 34;
  const row = stacked ? pictureH + 22 : pictureH + 26;
  const side = Math.round(stacked ? (width - 3 * gap) / 4 : height - row - CAPTION);
  const panel = (x: number): Rect => ({ x, y: row, width: side, height: side });
  const second = stacked ? { x: 0, y: height - pictureH } : { x: width - pictureW, y: 0 };
  const step = (width - side) / 3;
  return {
    source: { x: 0, y: 0, width: pictureW, height: pictureH },
    halftone: { ...second, width: pictureW, height: pictureH },
    panels: [panel(0), panel(Math.round(step)), panel(Math.round(step * 2)), panel(width - side)],
  };
}

function rays(ctx: CanvasRenderingContext2D, from: Rect, to: Rect): void {
  const down = to.y > from.y;
  const edge = down ? from.y + from.height : from.y;
  const near = down ? to.y : to.y + to.height;
  const path = new Path2D();
  for (const [start, end] of [
    [from.x, to.x + 0.5],
    [from.x + from.width, to.x + to.width - 0.5],
  ] as const) {
    path.moveTo(start, edge);
    path.lineTo(end, down ? near : near + CAPTION);
    path.lineTo(end, near);
  }
  cased(ctx, path, ACCENT, 1);
}

function arrow(ctx: CanvasRenderingContext2D, from: Rect, to: Rect): void {
  const y = Math.round(from.y + from.height / 2) + 0.5;
  const x = to.x - 5;
  ctx.strokeStyle = MUTED;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(from.x + from.width + 5, y);
  ctx.lineTo(x, y);
  ctx.moveTo(x - 4, y - 3.5);
  ctx.lineTo(x, y);
  ctx.lineTo(x - 4, y + 3.5);
  ctx.stroke();
}

function caption(ctx: CanvasRenderingContext2D, rect: Rect, label: string, value: string, wrong = false): void {
  const x = rect.x + rect.width / 2;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = LABEL;
  ctx.fillStyle = MUTED;
  ctx.fillText(label, x, rect.y + rect.height + 16);
  ctx.font = VALUE;
  ctx.fillStyle = wrong ? ERROR : INK;
  ctx.fillText(value, x, rect.y + rect.height + 31);
}

function drawLight(ctx: CanvasRenderingContext2D, rect: Rect, { channels, coverage, right }: Reading, wrong: boolean): void {
  const at = (value: number, light: number): readonly [number, number] => [
    rect.x + value * rect.width,
    rect.y + (1 - light) * rect.height,
  ];
  ctx.fillStyle = PAPER;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rect.x + Math.round(rect.width / 2) + 0.5, rect.y);
  ctx.lineTo(rect.x + Math.round(rect.width / 2) + 0.5, rect.y + rect.height);
  ctx.moveTo(rect.x, rect.y + Math.round(rect.height / 2) + 0.5);
  ctx.lineTo(rect.x + rect.width, rect.y + Math.round(rect.height / 2) + 0.5);
  ctx.stroke();

  const curve = new Path2D();
  for (let k = 0; k <= 40; k++) {
    const [x, y] = at(k / 40, toLinear(k / 40));
    if (k === 0) curve.moveTo(x, y);
    else curve.lineTo(x, y);
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.setLineDash(wrong ? [3, 3] : []);
  ctx.stroke(curve);
  ctx.setLineDash([]);
  if (wrong) {
    ctx.strokeStyle = ERROR;
    ctx.beginPath();
    ctx.moveTo(rect.x, rect.y + rect.height);
    ctx.lineTo(rect.x + rect.width, rect.y);
    ctx.stroke();
  }

  const level = at(0, coverage)[1];
  ctx.strokeStyle = wrong ? ERROR : ACCENT;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(rect.x, level);
  ctx.lineTo(rect.x + rect.width, level);
  ctx.stroke();
  if (wrong) {
    ctx.strokeStyle = ACCENT;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(rect.x, at(0, right)[1]);
    ctx.lineTo(rect.x + rect.width, at(0, right)[1]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  channels.forEach((byte, k) => {
    const value = byte / 255;
    const [x, y] = at(value, wrong ? value : toLinear(value));
    ctx.fillStyle = `rgb(${[0, 1, 2].map((c) => (c === k ? 255 : 90)).join(" ")})`;
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  });
  outlineRect(ctx, rect, LINE_STRONG);
}

export interface ImageScene {
  readonly screen: Screen;
  readonly reading: Reading;
  readonly source: HTMLCanvasElement;
  readonly ink: HTMLCanvasElement;
}

export function drawImageStage(ctx: CanvasRenderingContext2D, layout: ImageLayout, scene: ImageScene): void {
  const { source, halftone, panels } = layout;
  const { screen, reading } = scene;
  const { grid, mistake } = screen;
  const { dot, patch, channels, coverage, right } = reading;
  const [first, second, third, last] = panels;
  const wrong = mistake === "gamma";
  const ratio = scene.source.width / source.width;

  ctx.drawImage(scene.source, source.x, source.y, source.width, source.height);
  ctx.fillStyle = PAPER;
  ctx.fillRect(halftone.x, halftone.y, halftone.width, halftone.height);
  ctx.drawImage(scene.ink, halftone.x, halftone.y, halftone.width, halftone.height);
  outlineRect(ctx, source, LINE);
  outlineRect(ctx, halftone, LINE);

  const mark: Rect = { x: source.x + patch.x, y: source.y + patch.y, width: patch.width, height: patch.height };
  rays(ctx, mark, first);
  const box = new Path2D();
  box.rect(mark.x, mark.y, mark.width, mark.height);
  cased(ctx, box, ACCENT, 1.25);

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(scene.source, patch.x * ratio, patch.y * ratio, patch.width * ratio, patch.height * ratio, first.x, first.y, first.width, first.height);
  ctx.imageSmoothingEnabled = true;
  outlineRect(ctx, first, ACCENT);

  ctx.fillStyle = `rgb(${channels.join(" ")})`;
  ctx.fillRect(second.x, second.y, second.width, second.height);
  outlineRect(ctx, second, LINE_STRONG);
  drawLight(ctx, third, reading, wrong);

  const zoom = last.height / (CELLS_IN_LOUPE * grid.cell);
  const field = fieldAround(dot.x, dot.y, last, zoom, grid);
  const seen: Rect = { x: halftone.x + field.x, y: halftone.y + field.y, width: field.width, height: field.height };
  rays(ctx, seen, last);
  const cell = new Path2D();
  traceCorners(cell, cornersOf(OUTLINE.square, grid.angle), halftone.x + dot.x, halftone.y + dot.y, grid.cell / 2);
  cased(ctx, cell, ACCENT, 1.25);
  const size = sizeRule(mistake)(coverage, grid.cell, "circle");
  drawLoupe(ctx, scene.ink, scene.ink.width / halftone.width, {
    rect: last,
    field,
    zoom,
    x: dot.x,
    y: dot.y,
    cell: grid.cell,
    size,
    right: dotSize(right, grid.cell, "circle"),
    outline: OUTLINE.circle,
    angle: grid.angle,
    turn: 1,
    shape: "circle",
    focus: null,
    joins: null,
  });

  arrow(ctx, first, second);
  arrow(ctx, second, third);
  arrow(ctx, third, last);
  caption(ctx, first, "cell", `${Math.round(grid.cell)} px`);
  caption(ctx, second, "average", channels.join(" "));
  caption(ctx, third, "light", percent(coverage), wrong);
  caption(ctx, last, "s", `${size.toFixed(2)} px`, wrong);
}
