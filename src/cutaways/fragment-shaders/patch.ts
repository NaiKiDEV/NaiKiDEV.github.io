import { visibleSide } from "../shaders/pipeline/pixel.ts";
import type { CullSetting } from "../shaders/preset.ts";
import type { Box } from "../shaders/sheet.ts";
import type { Cell, Region, RegionRead, Slot } from "./views/readback.ts";

export type Point = readonly [number, number];

export interface Plan {
  readonly picture: Box;
  readonly side: Box | null;
  readonly unit: number;
  readonly target: Point;
}

export interface PlanSpec {
  readonly across: number;
  readonly side: "always" | "wide" | "none";
  readonly most?: number;
}

export const PHONE = 560;
export const HEAD = 22;
export const LEGEND = 20;
const GAP = 24;

const even = (v: number): number => Math.max(2, Math.floor(v / 2) * 2);

export function planFor(width: number, height: number, dpr: number, spec: PlanSpec): Plan {
  const phone = width < PHONE;
  const aside = spec.side === "always" || (spec.side === "wide" && !phone);
  const sideWidth = aside ? Math.round(phone ? width * 0.3 : Math.min(270, Math.max(224, width * 0.31))) : 0;
  const gap = aside ? (phone ? 12 : GAP) : 0;
  const w = Math.max(8, width - sideWidth - gap);
  const h = Math.max(8, height - HEAD - LEGEND);
  const unit = Math.max(1, Math.round((w / spec.across) * dpr)) / dpr;
  const target: Point = [even(w / unit), even(h / unit)];
  const picture = { x: 0, y: HEAD, w: target[0] * unit, h: target[1] * unit };
  return { picture, side: aside ? { x: width - sideWidth, y: HEAD, w: sideWidth, h: picture.h } : null, unit, target };
}

export interface View {
  readonly source: Box;
  readonly scale: number;
}

export function pixelSize(plan: Plan, rows: number, dpr: number): number {
  return Math.max(plan.unit, Math.round((plan.picture.h / rows) * dpr) / dpr);
}

export function keepInside(plan: Plan, size: number, x: number, y: number): [number, number] {
  const hold = (v: number, half: number, all: number): number => (half * 2 >= all ? all / 2 : Math.min(all - half, Math.max(half, v)));
  return [hold(x, plan.picture.w / size / 2, plan.target[0]), hold(y, plan.picture.h / size / 2, plan.target[1])];
}

export function follow(plan: Plan, size: number, centre: Point, pick: Point): [number, number] {
  const margin = 3;
  const w = plan.picture.w / size / 2 - margin;
  const h = plan.picture.h / size / 2 - margin;
  const near = Math.abs(pick[0] + 0.5 - centre[0]) <= w && Math.abs(pick[1] + 0.5 - centre[1]) <= h;
  return near ? [centre[0], centre[1]] : keepInside(plan, size, pick[0] + 0.5, pick[1] + 0.5);
}

export function viewOf(plan: Plan, zoom: number, size: number, centre: Point): View {
  const { unit, target, picture } = plan;
  const scale = unit * (size / unit) ** zoom;
  const k = zoom <= 0 || size === unit ? 0 : (1 / unit - 1 / scale) / (1 / unit - 1 / size);
  const w = picture.w / scale;
  const h = picture.h / scale;
  const x = target[0] / 2 + (centre[0] - target[0] / 2) * k;
  const y = target[1] / 2 + (centre[1] - target[1] / 2) * k;
  return { source: { x: x - w / 2, y: y - h / 2, w, h }, scale };
}

export function regionOf(source: Box, target: Point): Region {
  const x = Math.max(0, Math.floor(source.x / 2) * 2);
  const y = Math.max(0, Math.floor(source.y / 2) * 2);
  const right = Math.min(target[0], Math.ceil((source.x + source.w) / 2) * 2);
  const bottom = Math.min(target[1], Math.ceil((source.y + source.h) / 2) * 2);
  return { x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) };
}

export function around(pick: Point, size: number, target: Point): Region {
  const w = Math.min(size, target[0]);
  const h = Math.min(size, target[1]);
  const lead = Math.floor((size / 2 - 1) / 2) * 2;
  const hold = (v: number, n: number, all: number): number => Math.max(0, Math.min(Math.floor(v / 2) * 2 - lead, all - n));
  return { x: hold(pick[0], w, target[0]), y: hold(pick[1], h, target[1]), w, h };
}

export function cellAt(r: RegionRead, x: number, y: number): Cell | null {
  const cx = x - r.region.x;
  const cy = y - r.region.y;
  if (cx < 0 || cy < 0 || cx >= r.region.w || cy >= r.region.h) return null;
  return r.cells[cy * r.region.w + cx] ?? null;
}

export function fragmentsAt(cell: Cell, cull: CullSetting): number {
  if (cull === "none") return cell.total;
  return cull === "back" ? cell.front : cell.total - cell.front;
}

export function nearestSlot(cell: Cell | null, cull: CullSetting, depth: "less" | "always"): Slot | null {
  const seen = (cell?.slots ?? []).filter((s) => visibleSide(cull, s.front));
  if (!seen.length) return null;
  return depth === "less" ? seen.reduce((a, b) => (b.position[2]! < a.position[2]! ? b : a)) : seen[seen.length - 1]!;
}

export function quadOf(x: number, y: number, offset: Point = [0, 0]): [number, number] {
  return [Math.floor((x - offset[0]) / 2) * 2 + offset[0], Math.floor((y - offset[1]) / 2) * 2 + offset[1]];
}

const CORNERS: readonly Point[] = [[0, 0], [1, 0], [0, 1], [1, 1]];

export function quadCells(x: number, y: number): [number, number][] {
  return CORNERS.map(([dx, dy]) => [x + dx, y + dy]);
}

export interface Coverage {
  readonly covered: ReadonlySet<number>;
  readonly helpers: ReadonlySet<number>;
}

export function coverage(r: RegionRead, triangle: number, cull: CullSetting, offset: Point): Coverage {
  const { x: rx, y: ry, w, h } = r.region;
  const covered = new Set<number>();
  r.cells.forEach((c, i) => {
    if (c.slots.some((s) => s.triangle === triangle && visibleSide(cull, s.front))) covered.add(i);
  });
  const helpers = new Set<number>();
  for (const i of covered) {
    const [qx, qy] = quadOf(rx + (i % w), ry + Math.floor(i / w), offset);
    for (const [px, py] of quadCells(qx, qy)) {
      const cx = px - rx;
      const cy = py - ry;
      if (cx < 0 || cy < 0 || cx >= w || cy >= h) continue;
      const j = cy * w + cx;
      if (!covered.has(j)) helpers.add(j);
    }
  }
  return { covered, helpers };
}

export function helperCounts(r: RegionRead, cull: CullSetting, offset: Point): number[] {
  const out = new Array<number>(r.cells.length).fill(0);
  const triangles = new Set<number>();
  for (const c of r.cells) for (const s of c.slots) if (visibleSide(cull, s.front)) triangles.add(s.triangle);
  for (const t of triangles) for (const i of coverage(r, t, cull, offset).helpers) out[i]!++;
  return out;
}

export type Corner = readonly [number, number, number, number];
export type Corners = readonly [Corner, Corner, Corner];

function cross(a: readonly number[], b: readonly number[], x: number, y: number): number {
  return (b[0]! - a[0]!) * (y - a[1]!) - (b[1]! - a[1]!) * (x - a[0]!);
}

export function covers(t: readonly (readonly number[])[], x: number, y: number): boolean {
  const s = [cross(t[0]!, t[1]!, x, y), cross(t[1]!, t[2]!, x, y), cross(t[2]!, t[0]!, x, y)];
  return s.every((v) => v >= 0) || s.every((v) => v <= 0);
}

export function weights(t: Corners, x: number, y: number): { screen: number[]; perspective: number[] } {
  const area = cross(t[0], t[1], t[2][0], t[2][1]) || 1;
  const screen = [cross(t[1], t[2], x, y) / area, cross(t[2], t[0], x, y) / area, cross(t[0], t[1], x, y) / area];
  const over = screen.map((v, i) => v / (t[i]![3] || 1));
  const sum = over[0]! + over[1]! + over[2]! || 1;
  return { screen, perspective: over.map((v) => v / sum) };
}

export function countCovered(t: Corners, density: number): number {
  const pts = t.map((c) => [c[0] * density, c[1] * density]);
  const xs = pts.map((p) => p[0]!);
  const ys = pts.map((p) => p[1]!);
  let n = 0;
  for (let y = Math.floor(Math.min(...ys)); y < Math.max(...ys); y++) for (let x = Math.floor(Math.min(...xs)); x < Math.max(...xs); x++) if (covers(pts, x + 0.5, y + 0.5)) n++;
  return n;
}

export function footprint(uv: ArrayLike<number>, dx: ArrayLike<number>, dy: ArrayLike<number>): [number, number][] {
  return ([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] as const).map(([a, b]) => [uv[0]! + dx[0]! * a + dy[0]! * b, uv[1]! + dx[1]! * a + dy[1]! * b]);
}

export function mipLevel(dx: ArrayLike<number>, dy: ArrayLike<number>, size: Point): number {
  return Math.log2(Math.max(Math.hypot(dx[0]! * size[0], dx[1]! * size[1]), Math.hypot(dy[0]! * size[0], dy[1]! * size[1]), 1e-9));
}

export function closest(points: readonly Point[], to: Point): Point | null {
  let best: Point | null = null;
  let least = Infinity;
  for (const p of points) {
    const far = (p[0] - to[0]) ** 2 + (p[1] - to[1]) ** 2;
    if (far < least) {
      least = far;
      best = p;
    }
  }
  return best;
}
