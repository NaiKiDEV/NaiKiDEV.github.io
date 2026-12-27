import type { Side } from "./types";

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface LabelRequest {
  id: string;
  shape: readonly Point[];
  width: number;
  height: number;
  sides: readonly Side[];
  gap: number;
  when: number;
}

export interface LabelPlace {
  x: number;
  y: number;
  side: Side;
}

export interface LabelScene {
  requests: readonly LabelRequest[];
  obstacles: readonly { id: string; shape: readonly Point[]; when: number }[];
  strokes: readonly { points: readonly Point[]; when: number }[];
  frame: Rect;
}

const ALL: readonly Side[] = ["above", "below", "right", "left"];
const SLIDES = [0, -0.3, 0.3, -0.6, 0.6, -0.85, 0.85];
const COST = { label: 40, part: 24, outside: 60, stroke: 6, preference: 90, slide: 12 };
const PASSES = 4;
const AIR = 6;

const overlap = (a: Rect, b: Rect, room = 0): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + room) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + room);

const area = (r: Rect): number => (r.x1 - r.x0) * (r.y1 - r.y0);

const grown = (r: Rect, by: number): Rect => ({ x0: r.x0 - by, y0: r.y0 - by, x1: r.x1 + by, y1: r.y1 + by });

export function boundsOf(points: readonly Point[]): Rect {
  const out = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of points) {
    out.x0 = Math.min(out.x0, p.x);
    out.y0 = Math.min(out.y0, p.y);
    out.x1 = Math.max(out.x1, p.x);
    out.y1 = Math.max(out.y1, p.y);
  }
  return out;
}

export function convex(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const turn = (o: Point, a: Point, b: Point): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: readonly Point[]): Point[] => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

export function clip(shape: readonly Point[], box: Rect): Point[] {
  const edges: ((p: Point) => number)[] = [(p) => p.x - box.x0, (p) => box.x1 - p.x, (p) => p.y - box.y0, (p) => box.y1 - p.y];
  let left = [...shape];
  for (const inside of edges) {
    const kept: Point[] = [];
    for (let i = 0; i < left.length; i++) {
      const [a, b] = [left[i], left[(i + 1) % left.length]];
      const [da, db] = [inside(a), inside(b)];
      if (da >= 0) kept.push(a);
      if (da * db < 0) kept.push({ x: a.x + ((b.x - a.x) * da) / (da - db), y: a.y + ((b.y - a.y) * da) / (da - db) });
    }
    left = kept;
  }
  return left;
}

function covered(shape: readonly Point[], box: Rect): number {
  const inside = clip(shape, box);
  let sum = 0;
  for (let i = 0; i < inside.length; i++) {
    const [a, b] = [inside[i], inside[(i + 1) % inside.length]];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

function boxAt(r: LabelRequest, bounds: Rect, side: Side, slide: number): Rect {
  const { width, height, gap } = r;
  if (side === "above" || side === "below") {
    const x = (bounds.x0 + bounds.x1 - width) / 2 + (slide * (bounds.x1 - bounds.x0 + width)) / 2;
    const near = boundsOf(clip(r.shape, { x0: x - AIR, x1: x + width + AIR, y0: -1e5, y1: 1e5 }));
    const y = side === "above" ? near.y0 - gap - height : near.y1 + gap;
    return { x0: x, y0: y, x1: x + width, y1: y + height };
  }
  const y = (bounds.y0 + bounds.y1 - height) / 2 + (slide * (bounds.y1 - bounds.y0 + height)) / 2;
  const near = boundsOf(clip(r.shape, { x0: -1e5, x1: 1e5, y0: y - AIR, y1: y + height + AIR }));
  const x = side === "right" ? near.x1 + gap + AIR : near.x0 - gap - AIR - width;
  return { x0: x, y0: y, x1: x + width, y1: y + height };
}

interface Track {
  when: number;
  bounds: Rect;
  steps: readonly { x: number; y: number; length: number }[];
}

const trackOf = ({ points, when }: LabelScene["strokes"][number]): Track => ({
  when,
  bounds: boundsOf(points),
  steps: points.slice(1).map((b, i) => ({ x: (points[i].x + b.x) / 2, y: (points[i].y + b.y) / 2, length: Math.hypot(points[i].x - b.x, points[i].y - b.y) })),
});

function strokeLength(box: Rect, tracks: readonly Track[], when: number): number {
  let sum = 0;
  for (const track of tracks) {
    if ((track.when & when) === 0 || overlap(box, track.bounds, 1) === 0) continue;
    for (const s of track.steps) if (s.x > box.x0 && s.x < box.x1 && s.y > box.y0 && s.y < box.y1) sum += s.length;
  }
  return sum;
}

interface Option {
  box: Rect;
  side: Side;
  cost: number;
}

interface Choice {
  id: string;
  when: number;
  boxes: readonly Option[];
}

interface Settled {
  placed: Map<string, Option & { when: number }>;
  cost: number;
}

function settle(order: readonly Choice[]): Settled {
  const placed: Settled["placed"] = new Map();
  let total = 0;
  for (let pass = 0; pass < PASSES; pass++) {
    const before = total;
    total = 0;
    for (const { id, when, boxes } of order) {
      let best: Option | null = null;
      let least = Infinity;
      for (const option of boxes) {
        let cost = option.cost;
        for (const [other, { box, when: seen }] of placed) if (other !== id && (seen & when) !== 0) cost += overlap(option.box, box, 6) * COST.label;
        if (cost < least) [best, least] = [option, cost];
      }
      if (best) placed.set(id, { ...best, when });
      total += least;
    }
    if (total === before) break;
  }
  return { placed, cost: total };
}

export function placeLabels(scene: LabelScene): Map<string, LabelPlace> {
  const tracks = scene.strokes.map(trackOf);
  const obstacles = scene.obstacles.map((o) => ({ ...o, bounds: boundsOf(o.shape) }));
  const options = scene.requests.map((request): Choice => {
    const bounds = boundsOf(request.shape);
    const sides = [...request.sides, ...ALL.filter((s) => !request.sides.includes(s))];
    const boxes = sides.flatMap((side, rank) =>
      SLIDES.map((slide, turn) => {
        const box = boxAt(request, bounds, side, slide);
        let cost = rank * COST.preference + turn * COST.slide + (area(box) - overlap(box, scene.frame)) * COST.outside + strokeLength(grown(box, 3), tracks, request.when) * COST.stroke;
        for (const other of obstacles) {
          const wide = grown(box, 4);
          if (other.id !== request.id && (other.when & request.when) !== 0 && overlap(wide, other.bounds) > 0) cost += covered(other.shape, wide) * COST.part;
        }
        return { box, side, cost };
      }),
    );
    return { id: request.id, when: request.when, boxes: boxes.filter((b) => Number.isFinite(b.cost)) };
  });
  const reversed = [...options].reverse();
  let placed: Settled["placed"] = new Map();
  let least = Infinity;
  for (let start = 0; start < options.length; start++) {
    const order = start % 2 === 0 ? options : reversed;
    const tried = settle([...order.slice(start), ...order.slice(0, start)]);
    if (tried.cost < least) [placed, least] = [tried.placed, tried.cost];
  }
  return new Map([...placed].map(([id, { box, side }]) => [id, { x: Math.round(box.x0), y: Math.round(box.y0), side }]));
}
