import type { Graph, GraphNode, NodeKind } from "./graph.ts";
import { symbolOf } from "./graph.ts";
import { rgba, type Palette } from "./palette.ts";
import type { Brush } from "./plates.ts";

export interface Spot {
  readonly x: number;
  readonly y: number;
}

export interface NodeLook {
  readonly progress: number;
  readonly done: boolean;
  readonly failed: boolean;
}

export const IDLE: NodeLook = { progress: 0, done: false, failed: false };

function nodeColor(kind: NodeKind, c: Palette): string {
  switch (kind) {
    case "create":
    case "replacement":
      return c.create;
    case "update":
      return c.change;
    case "destroy":
    case "deposed":
      return c.destroy;
    case "read":
    case "import":
      return c.read;
    default:
      return c.muted;
  }
}

function channel(to: Spot, step: number, lane: number): number {
  return to.x - step * 0.5 + ((lane % 3) - 1) * Math.min(3, step * 0.12);
}

function radius(narrow: boolean, kind: NodeKind): number {
  if (kind === "still") return 2.6;
  return narrow ? 6.5 : 8.5;
}

function traceEdge(ctx: CanvasRenderingContext2D, from: Spot, to: Spot, r0: number, r1: number, step: number, lane: number): void {
  if (to.x <= from.x) {
    const out = Math.max(from.x, to.x) + 14;
    ctx.moveTo(from.x + r0, from.y);
    ctx.bezierCurveTo(out, from.y, out, to.y, to.x + r1, to.y);
    return;
  }
  ctx.moveTo(from.x + r0, from.y);
  if (Math.abs(from.y - to.y) > 1) {
    const cx = channel(to, step, lane);
    const r = Math.max(0, Math.min(5, Math.abs(to.y - from.y) / 2, cx - from.x - r0, to.x - r1 - cx));
    ctx.arcTo(cx, from.y, cx, to.y, r);
    ctx.arcTo(cx, to.y, to.x, to.y, r);
  }
  ctx.lineTo(to.x - r1, to.y);
}

export function pointOn(from: Spot, to: Spot, step: number, lane: number, p: number): Spot {
  if (to.x <= from.x) return { x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p };
  const cx = Math.abs(from.y - to.y) > 1 ? channel(to, step, lane) : to.x;
  const a = Math.abs(cx - from.x);
  const v = Math.abs(to.y - from.y);
  const z = Math.abs(to.x - cx);
  let d = p * (a + v + z);
  if (d <= a) return { x: from.x + d, y: from.y };
  d -= a;
  if (d <= v) return { x: cx, y: from.y + Math.sign(to.y - from.y) * d };
  return { x: cx + (d - v), y: to.y };
}

export function drawEdges(b: Brush, g: Graph, spots: ReadonlyMap<string, Spot>, nodes: ReadonlyMap<string, GraphNode>, step: number, narrow: boolean, alpha: (from: GraphNode, to: GraphNode) => number): void {
  const { ctx, colors: c } = b;
  for (const e of g.edges) {
    const from = spots.get(e.from);
    const to = spots.get(e.to);
    const a = nodes.get(e.from);
    const z = nodes.get(e.to);
    if (!from || !to || !a || !z) continue;
    const seen = alpha(a, z);
    if (seen <= 0) continue;
    ctx.strokeStyle = e.cycle ? rgba(c.destroy, seen) : e.waits ? rgba(c.text, 0.75 * seen) : rgba(c.muted, 0.42 * seen);
    ctx.lineWidth = e.waits || e.cycle ? 1.3 : 1;
    ctx.beginPath();
    traceEdge(ctx, from, to, radius(narrow, a.kind), radius(narrow, z.kind), step, z.lane);
    ctx.stroke();
  }
}

export function drawNode(b: Brush, n: GraphNode, at: Spot, look: NodeLook, narrow: boolean, alpha: number): void {
  if (alpha <= 0.01) return;
  const { ctx, colors: c } = b;
  const r = radius(narrow, n.kind);
  if (n.kind === "still") {
    ctx.fillStyle = rgba(n.cycle ? c.destroy : c.muted, alpha);
    ctx.beginPath();
    ctx.arc(at.x, at.y, n.cycle ? r + 1 : r, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const color = nodeColor(n.kind, c);
  const lit = look.failed ? c.destroy : color;
  ctx.beginPath();
  ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
  ctx.fillStyle = c.bg;
  ctx.fill();
  if (look.done && !look.failed) {
    ctx.fillStyle = rgba(color, 0.9 * alpha);
    ctx.fill();
  } else if (look.progress > 0) {
    ctx.fillStyle = rgba(color, 0.2 * alpha);
    ctx.fill();
  }
  ctx.strokeStyle = rgba(lit, (look.progress > 0 && !look.done ? 0.35 : 0.95) * alpha);
  ctx.lineWidth = 1.2;
  ctx.setLineDash(n.blocked ? [2, 2] : []);
  ctx.stroke();
  ctx.setLineDash([]);
  if (look.progress > 0 && !look.done) {
    ctx.strokeStyle = rgba(lit, alpha);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(at.x, at.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * look.progress);
    ctx.stroke();
  }
  const sign = look.failed ? "x" : symbolOf(n.kind);
  ctx.fillStyle = look.done && !look.failed ? rgba(c.bg, alpha) : rgba(lit, alpha);
  if (sign === "+" || sign === "-") {
    const half = r * 0.48;
    ctx.fillRect(at.x - half, at.y - 0.8, half * 2, 1.6);
    if (sign === "+") ctx.fillRect(at.x - 0.8, at.y - half, 1.6, half * 2);
  } else if (sign === ".") {
    ctx.fillRect(at.x - 1.3, at.y - 1.3, 2.6, 2.6);
  } else {
    ctx.font = `500 ${narrow ? 11 : 12}px ${c.mono}`;
    ctx.textAlign = "center";
    ctx.fillText(sign, at.x, at.y + 4);
    ctx.textAlign = "left";
  }
  if (n.blocked && n.kind === "destroy") {
    ctx.fillStyle = rgba(c.destroy, alpha);
    ctx.fillRect(at.x - r - 4.5, at.y - r, 2, r * 2);
  }
}
