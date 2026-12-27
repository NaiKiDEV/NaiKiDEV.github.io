import { layoutOf, routeKey, routesOf, type Box, type Grid, type Places, type Point, type Sized } from "./layout";
import type { CodeFile, Import, LineKind, Structure } from "./lineage";

export interface Side {
  readonly structure: Structure;
  readonly removed: readonly string[];
}

export interface Drawing {
  readonly places: Places;
  readonly before: Side | null;
  readonly after: Side;
}

interface Mark {
  readonly box: number;
  readonly line: number;
  readonly file: string;
  readonly indent: number;
  readonly words: readonly number[];
}

interface Line {
  readonly kind: LineKind | "gone";
  readonly from: Mark | null;
  readonly to: Mark | null;
  readonly late: number;
}

export interface Film {
  readonly lines: readonly Line[];
  readonly names: readonly string[];
  readonly drawing: Drawing;
}

export const COLORS: Readonly<Record<LineKind | "gone", string>> = {
  same: "#ece8df",
  moved: "#9ecbff",
  new: "#8fd19e",
  gone: "#f28b82",
};

const GROUND = "#15181a";
const FRAME = "#464c53";
const INK = "#ece8df";
const MAX_CHARS = 96;
const RADIUS = 5;

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const between = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
const ease = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
const mix = (a: number, b: number, p: number) => a + (b - a) * p;

export const TRAVEL = [0.14, 0.6] as const;
const STAGGER = 0.16;

export const travel = (p: number, late: number): number => ease(between(p, TRAVEL[0] + late * STAGGER, TRAVEL[1] + late * STAGGER));

function marksOf(structure: Structure): readonly Mark[] {
  return structure.files.flatMap((file, box) =>
    file.lines.map((line, index): Mark => {
      const [indent = 0, ...words] = [...line.shape].map((c) => Number.parseInt(c, 36));
      return { box, line: index, file: file.name, indent, words };
    }),
  );
}

export function filmOf(drawing: Drawing): Film {
  const was = drawing.before ? marksOf(drawing.before.structure) : [];
  const is = marksOf(drawing.after.structure);
  const flat = drawing.after.structure.files.flatMap((file) => file.lines);
  const kept = new Set<number>();
  const lines = is.map((to, i): Line => {
    const line = flat[i];
    const late = is.length > 1 ? i / (is.length - 1) : 0;
    if (!drawing.before) return { kind: "same", from: to, to, late: 0 };
    if (!line || line.from === null) return { kind: "new", from: null, to, late };
    kept.add(line.from);
    return { kind: line.kind, from: was[line.from] ?? null, to, late: line.kind === "moved" ? late : 0 };
  });
  const gone = was.flatMap((from, i): Line[] => (kept.has(i) ? [] : [{ kind: "gone", from, to: null, late: 0 }]));
  const names = [...new Set([...(drawing.before?.structure.files ?? []), ...drawing.after.structure.files].map((f) => f.name))];
  return { lines: [...lines, ...gone], names, drawing };
}

const sized = (files: readonly CodeFile[]): readonly Sized[] => files.map((f) => ({ name: f.name, lines: f.lines.length }));

export interface Plan {
  readonly grid: Grid;
  readonly before: ReadonlyMap<string, Box>;
  readonly after: ReadonlyMap<string, Box>;
  readonly ghosts: readonly Box[];
}

const byName = (boxes: readonly Box[]) => new Map(boxes.map((b) => [b.name, b]));

export function planOf({ places, before, after }: Drawing, grid: Grid, width: number): Plan {
  const now = layoutOf(grid, places, sized(after.structure.files), after.removed, width);
  const was = before ? layoutOf(grid, places, sized(before.structure.files), [], width) : now;
  return { grid, before: byName(was.boxes), after: byName(now.boxes), ghosts: now.ghosts };
}

export interface Shown {
  readonly box: Box;
  readonly alpha: number;
}

export function boxAt(plan: Plan, name: string, p: number): Shown | null {
  const a = plan.before.get(name);
  const b = plan.after.get(name);
  const t = travel(p, 0);
  if (a && b) return { box: { name, x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), w: mix(a.w, b.w, t), h: mix(a.h, b.h, t) }, alpha: 1 };
  if (a) return { box: a, alpha: 1 - between(p, 0.05, 0.3) };
  return b ? { box: b, alpha: between(p, 0.12, 0.35) } : null;
}

type Ctx = CanvasRenderingContext2D;

function trace(ctx: Ctx, points: readonly Point[]): void {
  const [first, ...rest] = points;
  if (!first) return;
  ctx.moveTo(first[0], first[1]);
  rest.forEach((point, i) => {
    const next = rest[i + 1];
    if (next) ctx.arcTo(point[0], point[1], next[0], next[1], Math.min(RADIUS, Math.abs(point[1] - (points[i]?.[1] ?? 0)) / 2 || RADIUS));
    else ctx.lineTo(point[0], point[1]);
  });
}

const lengthOf = (points: readonly Point[]) => points.slice(1).reduce((sum, [x, y], i) => sum + Math.abs(x - (points[i]?.[0] ?? 0)) + Math.abs(y - (points[i]?.[1] ?? 0)), 0);

function drawImports(ctx: Ctx, film: Film, plan: Plan, p: number): void {
  const { before, after } = film.drawing;
  const boxes = new Map(film.names.flatMap((name) => {
    const shown = boxAt(plan, name, p);
    return shown ? [[name, shown.box] as const] : [];
  }));
  const was = new Set(before?.structure.imports.map(routeKey));
  const has = new Set(after.structure.imports.map(routeKey));
  const draw = (imports: readonly Import[], pick: (key: string) => { alpha: number; share: number; ink: boolean } | null) => {
    for (const { key, points } of routesOf(plan.grid, film.drawing.places, boxes, imports)) {
      const how = pick(key);
      if (!how || how.alpha <= 0 || how.share <= 0) continue;
      const length = lengthOf(points);
      ctx.globalAlpha = how.alpha;
      ctx.strokeStyle = how.ink ? INK : "#9da1a6";
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 1.2;
      ctx.setLineDash(how.share < 1 ? [length * how.share, length] : []);
      ctx.beginPath();
      trace(ctx, points);
      ctx.stroke();
      ctx.setLineDash([]);
      const start = points[0];
      const end = points[points.length - 1];
      const near = points[points.length - 2];
      if (!start || !end || !near) continue;
      ctx.beginPath();
      ctx.arc(start[0] + 1.5, start[1], 1.9, 0, Math.PI * 2);
      if (how.share === 1) {
        const back = end[0] > near[0] ? -7 : 7;
        ctx.moveTo(end[0], end[1]);
        ctx.lineTo(end[0] + back, end[1] - 3.4);
        ctx.lineTo(end[0] + back, end[1] + 3.4);
      }
      ctx.fill();
    }
  };
  if (before && p < 1) draw(before.structure.imports.filter((e) => !has.has(routeKey(e))), () => ({ alpha: 0.7 * (1 - between(p, 0, 0.16)), share: 1, ink: false }));
  draw(after.structure.imports, (key) => {
    if (!before || was.has(key)) return { alpha: 0.7, share: 1, ink: false };
    return { alpha: 1, share: ease(between(p, 0.72, 0.98)), ink: true };
  });
  ctx.globalAlpha = 1;
}

function drawFrames(ctx: Ctx, film: Film, plan: Plan, p: number): void {
  ctx.lineWidth = 1;
  for (const name of film.names) {
    const shown = boxAt(plan, name, p);
    if (!shown || shown.alpha <= 0) continue;
    const { x, w } = shown.box;
    const y = shown.box.y - plan.grid.head;
    const h = shown.box.h + plan.grid.head;
    ctx.globalAlpha = shown.alpha;
    ctx.fillStyle = GROUND;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = FRAME;
    ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w) - 1, Math.round(h) - 1);
  }
  const alpha = between(p, 0.4, 0.7);
  if (alpha > 0) {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = COLORS.gone;
    ctx.setLineDash([3, 3]);
    for (const { x, y, w } of plan.ghosts) ctx.strokeRect(Math.round(x) + 0.5, Math.round(y - plan.grid.head) + 0.5, Math.round(w) - 1, plan.grid.head + plan.grid.ghost - 1);
    ctx.setLineDash([]);
  }
  ctx.globalAlpha = 1;
}

interface Spot {
  readonly x: number;
  readonly y: number;
  readonly w: number;
}

function spotOf(plan: Plan, side: "before" | "after", mark: Mark): Spot | null {
  const box = plan[side].get(mark.file);
  return box ? { x: box.x + plan.grid.pad + 1, y: box.y + plan.grid.pad + mark.line * plan.grid.pitch, w: box.w - plan.grid.pad * 2 - 2 } : null;
}

function drawWords(ctx: Ctx, mark: Mark, x: number, y: number, w: number, h: number, share: number): void {
  const unit = w / MAX_CHARS;
  const limit = MAX_CHARS * share;
  let at = mark.indent;
  for (const word of mark.words) {
    if (at >= limit) return;
    const size = Math.min(word, limit - at);
    ctx.fillRect(x + at * unit, y, Math.max(1, size * unit), h);
    at += word + 1;
  }
}

function drawLine(ctx: Ctx, plan: Plan, line: Line, p: number, still: boolean): void {
  const h = Math.max(1, plan.grid.pitch - 1);
  const a = line.from && spotOf(plan, "before", line.from);
  const b = line.to && spotOf(plan, "after", line.to);
  if (line.kind === "gone") {
    if (!a || !line.from || p >= 0.32) return;
    ctx.globalAlpha = p <= 0 ? 0.6 : 0.95 * (1 - between(p, 0.1, 0.32));
    ctx.fillStyle = p <= 0 ? COLORS.same : COLORS.gone;
    drawWords(ctx, line.from, a.x, a.y, a.w, h, 1);
    return;
  }
  if (!b || !line.to) return;
  if (line.kind === "new") {
    const share = between(p, 0.5 + line.late * 0.3, 0.66 + line.late * 0.3);
    if (share <= 0) return;
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = COLORS.new;
    drawWords(ctx, line.to, b.x, b.y, b.w, h, share);
    return;
  }
  if (!a || !line.from) return;
  const t = travel(p, line.late);
  const moved = line.kind === "moved" && p > 0;
  ctx.globalAlpha = moved ? 1 : still ? 0.55 : 0.6;
  ctx.fillStyle = moved ? COLORS.moved : COLORS.same;
  drawWords(ctx, t < 0.5 ? line.from : line.to, mix(a.x, b.x, t), mix(a.y, b.y, t), mix(a.w, b.w, t), h, 1);
}

export function drawStructure(ctx: Ctx, film: Film, plan: Plan, p: number): void {
  drawImports(ctx, film, plan, p);
  drawFrames(ctx, film, plan, p);
  const still = p >= 1;
  for (const kind of ["gone", "same", "new", "moved"] as const) {
    for (const line of film.lines) if (line.kind === kind) drawLine(ctx, plan, line, p, still);
  }
  ctx.globalAlpha = 1;
}
