import { lattice, toLinear, traceDot, type Dot, type Grid, type Shape } from "./halftone.ts";
import { drawLoupe, fieldAround } from "./loupe.ts";
import { drawWith, insideEdgeGrid, traceWith, type Mistake } from "./mistakes.ts";
import { cornersOf, traceCorners } from "./outline.ts";
import { ACCENT, INK, LINE, PAPER, cased, outlineRect, type Rect } from "./paint.ts";
import { CELL, cornerDot, gridOf, rightSize, type Frame } from "./tone.ts";
import { flatTone } from "./ui.ts";

const CELLS_IN_LOUPE = 2.3;

export interface StageLayout {
  readonly asked: Rect;
  readonly tile: Rect;
  readonly loupe: Rect;
  readonly zoom: number;
}

export interface Scene {
  readonly frame: Frame;
  readonly shape: Shape;
  readonly mistake: Mistake | null;
  readonly focus: string | null;
  readonly settled: boolean;
}

export function stageLayout(width: number, height: number): StageLayout {
  const gap = Math.round(Math.min(Math.max(width * 0.045, 10), 26));
  const rest = Math.max(width - height - gap, 40);
  const asked = Math.round(rest * 0.25);
  return {
    asked: { x: 0, y: 0, width: asked, height },
    tile: { x: asked, y: 0, width: height, height },
    loupe: { x: asked + height + gap, y: 0, width: rest - asked, height },
    zoom: height / (CELLS_IN_LOUPE * CELL),
  };
}

function builtDots(grid: Grid, built: number): number {
  if (built >= 1) return Infinity;
  let total = 0;
  for (const _ of lattice(grid)) total += 1;
  return Math.ceil(total * built);
}

export function paintInk(ctx: CanvasRenderingContext2D, side: number, scene: Scene): void {
  const { frame, shape, mistake, settled } = scene;
  const grid = gridOf(side, frame, shape);
  ctx.fillStyle = INK;
  if (settled || mistake === "no-moveto") {
    const asked = mistake === "gamma" ? frame.tone : toLinear(frame.tone);
    drawWith(ctx, grid, () => asked, mistake, builtDots(grid, frame.built));
    return;
  }
  const size = rightSize(frame) * frame.ratio;
  const corners = cornersOf(frame.outline, frame.angle * frame.turn);
  ctx.beginPath();
  for (const dot of lattice(grid)) {
    const own = frame.edges === 1 || insideEdgeGrid(grid, dot) ? size : size * frame.edges;
    if (own > 0) traceCorners(ctx, corners, dot.x, dot.y, own);
  }
  ctx.fill();
}

function followed(grid: Grid, { corner }: Frame): Dot {
  const middle: Dot = { x: grid.width / 2, y: grid.height / 2, i: 0, j: 0 };
  if (corner === 0) return middle;
  const end = cornerDot(grid);
  return { ...end, x: middle.x + (end.x - middle.x) * corner, y: middle.y + (end.y - middle.y) * corner };
}

function highlightReach(ctx: CanvasRenderingContext2D, grid: Grid, size: number): void {
  ctx.fillStyle = ACCENT;
  ctx.beginPath();
  for (const dot of lattice(grid)) if (!insideEdgeGrid(grid, dot)) traceDot(ctx, grid, dot, size);
  ctx.fill();
}

function drawLeader(ctx: CanvasRenderingContext2D, field: Rect, { tile, loupe }: StageLayout): void {
  const x = tile.x + field.x;
  const y = tile.y + field.y;
  const box = new Path2D();
  box.rect(x, y, field.width, field.height);
  const rays = new Path2D();
  rays.moveTo(x + field.width, y);
  rays.lineTo(loupe.x, loupe.y + 0.5);
  rays.moveTo(x + field.width, y + field.height);
  rays.lineTo(loupe.x, loupe.y + loupe.height - 0.5);
  cased(ctx, rays, ACCENT, 1);
  cased(ctx, box, ACCENT, 1.25);
}

export function drawStage(ctx: CanvasRenderingContext2D, ink: HTMLCanvasElement, layout: StageLayout, scene: Scene): void {
  const { asked, tile, loupe, zoom } = layout;
  const { frame, focus, mistake, shape } = scene;
  const grid = gridOf(tile.width, frame, shape);
  const right = rightSize(frame);
  ctx.fillStyle = flatTone(toLinear(frame.tone));
  ctx.fillRect(asked.x, asked.y, asked.width, asked.height);
  ctx.fillStyle = PAPER;
  ctx.fillRect(tile.x, tile.y, tile.width, tile.height);
  ctx.drawImage(ink, tile.x, tile.y, tile.width, tile.height);
  if (focus === "reach" && mistake === null) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(tile.x, tile.y, tile.width, tile.height);
    ctx.clip();
    ctx.translate(tile.x, tile.y);
    highlightReach(ctx, grid, right);
    ctx.restore();
  }
  outlineRect(ctx, asked, LINE);
  outlineRect(ctx, tile, focus === "reach" ? ACCENT : LINE);

  const dot = followed(grid, frame);
  const field = fieldAround(dot.x, dot.y, loupe, zoom, tile);
  drawLeader(ctx, field, layout);
  drawLoupe(ctx, ink, ink.width / tile.width, {
    rect: loupe,
    field,
    zoom,
    x: dot.x,
    y: dot.y,
    cell: CELL,
    size: right * frame.ratio * (frame.corner > 0 ? frame.edges : 1),
    right,
    outline: frame.outline,
    angle: frame.angle,
    turn: frame.turn,
    shape,
    focus,
    joins:
      mistake === "no-moveto"
        ? (path) => {
            path.beginPath();
            traceWith(path, grid, () => toLinear(frame.tone), mistake, builtDots(grid, frame.built));
          }
        : null,
  });
}
