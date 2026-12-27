import type { Step } from "./pipeline.ts";

export type Point = readonly [x: number, y: number];

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Layout {
  readonly width: number;
  readonly height: number;
  readonly narrow: boolean;
  readonly compact: boolean;
  readonly okX: number;
  readonly errX: number;
  readonly start: number;
  readonly boxes: readonly Box[];
  readonly gap: number;
  readonly font: number;
}

export interface Leg {
  readonly step: number;
  readonly track: "ok" | "err" | "out" | "throw";
  readonly points: readonly Point[];
  readonly from: number;
  readonly to: number;
}

export interface Route {
  readonly legs: readonly Leg[];
  readonly shown: readonly number[];
  readonly end: number;
}

export const WIDE = { main: 608, compact: 614 };

const NARROW = 480;
const TURN = 12;
const SPEED = 0.42;
const DWELL = 130;
const EXIT = 24;
const CHAR = 0.601;
const FAILS = [true, true, false, false];

export const canFail = (index: number): boolean => FAILS[index] ?? false;

export function layoutFor(width: number, compact: boolean): Layout {
  const narrow = width < NARROW;
  const boxH = compact ? 22 : 30;
  const gap = compact ? 20 : narrow ? 38 : 36;
  const start = compact ? 21 : 16;
  const boxW = narrow ? Math.min(width - 74, 236) : 236;
  const okX = compact ? 16 : 20;
  const errX = narrow ? width - 12 : compact ? 312 : 314;
  const boxes = [0, 1, 2, 3].map((k): Box => {
    const last = k === 3;
    return { x: 0, y: start + k * (boxH + gap), width: last ? (narrow ? width : errX + 14) : boxW, height: boxH };
  });
  const bottom = start + 4 * boxH + 3 * gap;
  return {
    width,
    height: bottom + (narrow ? (compact ? 20 : 28) : 1),
    narrow,
    compact,
    okX,
    errX,
    start,
    boxes,
    gap,
    font: narrow || compact ? 11 : 11.5,
  };
}

const boxAt = (layout: Layout, index: number): Box => layout.boxes[index] ?? { x: 0, y: 0, width: 0, height: 0 };

export const middle = (box: Box): number => box.y + box.height / 2;

export function switchPoints(layout: Layout, index: number): Point[] {
  const box = boxAt(layout, index);
  const y = middle(box);
  const { errX } = layout;
  const points: Point[] = [[box.x + box.width, y], [errX - TURN, y]];
  for (let k = 1; k <= 6; k++) {
    const a = (k / 6) * (Math.PI / 2);
    points.push([errX - TURN + TURN * Math.sin(a), y + TURN - TURN * Math.cos(a)]);
  }
  points.push([errX, boxAt(layout, index + 1).y]);
  return points;
}

function downOk(layout: Layout, index: number): Point[] {
  const box = boxAt(layout, index);
  return [[layout.okX, box.y + box.height], [layout.okX, boxAt(layout, index + 1).y]];
}

function pastBox(layout: Layout, index: number): Point[] {
  return [[layout.errX, boxAt(layout, index).y], [layout.errX, boxAt(layout, index + 1).y]];
}

export function exitPoints(layout: Layout): Point[] {
  const box = boxAt(layout, 3);
  if (layout.narrow) return [[layout.okX, box.y + box.height], [layout.okX, box.y + box.height + (layout.compact ? 12 : 17)]];
  return [[box.width, middle(box)], [box.width + EXIT, middle(box)]];
}

export const pathOf = (points: readonly Point[]): string =>
  points.map(([x, y], k) => `${k === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

export function lengthOf(points: readonly Point[]): number {
  let sum = 0;
  for (let k = 1; k < points.length; k++) {
    const [x, y] = points[k] ?? [0, 0];
    const [px, py] = points[k - 1] ?? [0, 0];
    sum += Math.hypot(x - px, y - py);
  }
  return sum;
}

export function pointAlong(points: readonly Point[], share: number): Point {
  let left = lengthOf(points) * Math.min(Math.max(share, 0), 1);
  for (let k = 1; k < points.length; k++) {
    const [x, y] = points[k] ?? [0, 0];
    const [px, py] = points[k - 1] ?? [0, 0];
    const step = Math.hypot(x - px, y - py);
    if (left <= step && step > 0) return [px + ((x - px) * left) / step, py + ((y - py) * left) / step];
    left -= step;
  }
  return points[points.length - 1] ?? [0, 0];
}

export function routeOf(steps: readonly Step[], layout: Layout): Route {
  const legs: Leg[] = [];
  const shown: number[] = [];
  let now = 0;
  const add = (step: number, track: Leg["track"], points: readonly Point[]) => {
    const to = now + lengthOf(points) / SPEED;
    legs.push({ step, track, points, from: now, to });
    now = to;
  };
  add(-1, "ok", [[layout.okX, 0], [layout.okX, layout.start]]);
  steps.forEach((step, k) => {
    if (step.ran) now += DWELL;
    shown.push(step.ran ? now : now + layout.gap / SPEED);
    if (k === steps.length - 1) add(k, step.to === "throw" ? "throw" : "out", exitPoints(layout));
    else if (step.to === "ok") add(k, "ok", downOk(layout, k));
    else add(k, "err", step.from === "err" ? pastBox(layout, k) : switchPoints(layout, k));
  });
  return { legs, shown, end: now };
}

export function firstChange(before: readonly Step[], after: readonly Step[]): number | null {
  const at = after.findIndex((step, k) => {
    const old = before[k];
    return !old || old.from !== step.from || old.to !== step.to || old.ran !== step.ran;
  });
  return at < 0 ? null : at;
}

export const charsIn = (width: number, font: number): number => Math.max(Math.floor(width / (font * CHAR)), 4);

export function wrap(text: string, chars: number, lines: number): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > 0 && out.length < lines) {
    if (rest.length <= chars) {
      out.push(rest);
      return out;
    }
    if (out.length === lines - 1) {
      out.push(`${rest.slice(0, chars - 3).trimEnd()}...`);
      return out;
    }
    const space = rest.lastIndexOf(" ", chars);
    const cut = space > chars * 0.4 ? space : chars;
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  return out;
}

export function valueOf(step: Step): string {
  const inner = /^(?:Ok|Err)\((.*)\)$/s.exec(step.output);
  return inner?.[1] ?? step.output;
}
