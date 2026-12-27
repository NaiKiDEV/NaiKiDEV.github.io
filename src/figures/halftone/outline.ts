import type { Shape } from "./halftone.ts";

export const OUTLINE: Record<Shape, number> = { square: 0, circle: 0.5, diamond: 1 };

const STRAIGHT = 0.03;
const STEPS = 64;
const CORNERS = 32;
const HALVINGS = 20;

export function reach(outline: number, theta: number): number {
  const a = Math.abs(Math.cos(theta));
  const b = Math.abs(Math.sin(theta));
  if (outline < STRAIGHT) return 1 / Math.max(a, b);
  const power = 1 / outline;
  return (a ** power + b ** power) ** -outline;
}

const SLICE = Math.PI / 4 / STEPS;
const EDGE = Float64Array.from({ length: STEPS }, (_, k) => 0.5 / Math.cos((k + 0.5) * SLICE));

function reaches(outline: number): Float64Array {
  return Float64Array.from({ length: STEPS }, (_, k) => reach(outline, (k + 0.5) * SLICE));
}

function inkWithin(size: number, radii: Float64Array): number {
  let sum = 0;
  for (let k = 0; k < STEPS; k++) sum += Math.min(size * (radii[k] ?? 0), EDGE[k] ?? 0) ** 2;
  return 4 * sum * SLICE;
}

export const inkOf = (size: number, outline: number): number => inkWithin(size, reaches(outline));

export const fullReach = (outline: number): number => Math.SQRT1_2 / reach(outline, Math.PI / 4);

export function sizerFor(outline: number): (coverage: number) => number {
  const radii = reaches(outline);
  const full = fullReach(outline);
  return (coverage) => {
    if (coverage <= 0) return 0;
    if (coverage >= 1) return full;
    let low = 0;
    let high = full;
    for (let step = 0; step < HALVINGS; step++) {
      const mid = (low + high) / 2;
      if (inkWithin(mid, radii) < coverage) low = mid;
      else high = mid;
    }
    return high;
  };
}

export type Corners = readonly (readonly [x: number, y: number])[];

export function cornersOf(outline: number, turn: number): Corners {
  const flat = outline === 0 || outline === 1;
  const count = flat ? 4 : CORNERS;
  const start = outline === 0 ? Math.PI / 4 : 0;
  return Array.from({ length: count }, (_, k) => {
    const theta = start + (k * 2 * Math.PI) / count;
    const r = reach(outline, theta);
    return [r * Math.cos(theta + turn), r * Math.sin(theta + turn)] as const;
  });
}

export function traceCorners(path: CanvasPath, corners: Corners, x: number, y: number, size: number): void {
  corners.forEach(([dx, dy], k) => {
    if (k === 0) path.moveTo(x + dx * size, y + dy * size);
    else path.lineTo(x + dx * size, y + dy * size);
  });
  path.closePath();
}
