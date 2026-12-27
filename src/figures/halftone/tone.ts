import { dotSize, lattice, toEncoded, toLinear, type Dot, type Grid, type Shape } from "./halftone.ts";
import { blendedSize, coverageForTone, insideEdgeGrid, sizeRule, type Mistake } from "./mistakes.ts";
import { OUTLINE, sizerFor } from "./outline.ts";

export const CELL = 10;

const RAD = Math.PI / 180;
const TONE_STEP = 0.005;
const VISIBLE = 1.02;
const UPRIGHT = 10;
const WORST: Record<Shape, number> = { circle: 0.88, diamond: 0.75, square: 0.75 };

export interface Settings {
  readonly tone: number;
  readonly shape: Shape;
  readonly degrees: number;
}

export interface Frame {
  readonly tone: number;
  readonly outline: number;
  readonly angle: number;
  readonly ratio: number;
  readonly turn: number;
  readonly edges: number;
  readonly built: number;
  readonly corner: number;
  readonly drawn: number;
}

const toneFor = (coverage: number): number => Math.round(toEncoded(coverage) / TONE_STEP) * TONE_STEP;

function turned(degrees: number): number {
  const lean = degrees % 90;
  return Math.min(lean, 90 - lean) < UPRIGHT ? 45 : degrees;
}

export function presetFor(mistake: Mistake, settings: Settings): Settings {
  const asked = toLinear(settings.tone);
  if (mistake === "linear-blend") {
    const shape = settings.shape === "square" ? "circle" : settings.shape;
    const visible = asked < 0.98 && blendedSize(asked, CELL, shape) > dotSize(asked, CELL, shape) * VISIBLE;
    return { ...settings, shape, tone: visible ? settings.tone : toneFor(WORST[shape]) };
  }
  if (mistake === "unrotated") {
    return {
      shape: settings.shape === "circle" ? "square" : settings.shape,
      tone: asked < 0.6 ? toneFor(0.8) : settings.tone,
      degrees: 45,
    };
  }
  if (mistake === "no-diagonal") return { ...settings, degrees: turned(settings.degrees) };
  return settings;
}

export function changed(before: Settings, after: Settings): Partial<Settings> {
  return {
    ...(before.tone === after.tone ? {} : { tone: before.tone }),
    ...(before.shape === after.shape ? {} : { shape: before.shape }),
    ...(before.degrees === after.degrees ? {} : { degrees: before.degrees }),
  };
}

export function frameFor({ tone, shape, degrees }: Settings, mistake: Mistake | null, drawn: number): Frame {
  const right = dotSize(toLinear(tone), CELL, shape);
  const size = sizeRule(mistake)(coverageForTone(tone, mistake), CELL, shape);
  return {
    tone,
    outline: OUTLINE[shape],
    angle: degrees * RAD,
    ratio: right > 0 ? size / right : 1,
    turn: mistake === "unrotated" ? 0 : 1,
    edges: mistake === "no-diagonal" ? 0 : 1,
    built: 1,
    corner: mistake === "no-diagonal" ? 1 : 0,
    drawn,
  };
}

const mix = (from: number, to: number, t: number): number => from + (to - from) * t;

export function between(from: Frame, to: Frame, t: number): Frame {
  if (t >= 1) return to;
  return {
    tone: mix(from.tone, to.tone, t),
    outline: mix(from.outline, to.outline, t),
    angle: mix(from.angle, to.angle, t),
    ratio: mix(from.ratio, to.ratio, t),
    turn: mix(from.turn, to.turn, t),
    edges: mix(from.edges, to.edges, t),
    built: mix(from.built, to.built, t),
    corner: mix(from.corner, to.corner, t),
    drawn: mix(from.drawn, to.drawn, t),
  };
}

export const rightSize = (frame: Frame): number => CELL * sizerFor(frame.outline)(toLinear(frame.tone));

export const gridOf = (side: number, frame: Frame, shape: Shape): Grid => ({
  width: side,
  height: side,
  cell: CELL,
  angle: frame.angle,
  shape,
});

export function cornerDot(grid: Grid): Dot {
  const inset = grid.cell * 0.4;
  let best: Dot = { x: grid.width - grid.cell / 2, y: grid.cell / 2, i: NaN, j: NaN };
  let score = -Infinity;
  for (const dot of lattice(grid)) {
    if (insideEdgeGrid(grid, dot)) continue;
    if (dot.x > grid.width - inset || dot.x < inset || dot.y < inset || dot.y > grid.height - inset) continue;
    if (dot.x - dot.y <= score) continue;
    score = dot.x - dot.y;
    best = dot;
  }
  return best;
}
