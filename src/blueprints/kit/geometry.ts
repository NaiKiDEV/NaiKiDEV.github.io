import type { Arrow, Box, PieceShape, RegionPlace, Variant } from "./types";

export const CYL = 7;
const CUT = 7;
const GAP = 4;

export interface Point {
  x: number;
  y: number;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpBox(a: Box, b: Box, t: number): Box {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t) };
}

export function lerpRegion(a: RegionPlace, b: RegionPlace, t: number): RegionPlace {
  return { ...b, ...lerpBox(a, b, t), round: lerp(a.round ?? 0, b.round ?? 0, t) };
}

const n = (v: number): string => (Math.round(v * 100) / 100).toString();

export function piecePaths(shape: PieceShape, b: Box): { body: string; cap?: string } {
  const { x, y, w, h } = b;
  if (shape === "store") {
    const ry = Math.min(CYL, h / 4);
    return {
      body: `M${n(x)} ${n(y + ry)}L${n(x)} ${n(y + h - ry)}A${n(w / 2)} ${n(ry)} 0 0 0 ${n(x + w)} ${n(y + h - ry)}L${n(x + w)} ${n(y + ry)}`,
      cap: `M${n(x)} ${n(y + ry)}A${n(w / 2)} ${n(ry)} 0 1 0 ${n(x + w)} ${n(y + ry)}A${n(w / 2)} ${n(ry)} 0 1 0 ${n(x)} ${n(y + ry)}Z`,
    };
  }
  if (shape === "port") {
    const c = Math.min(CUT, h / 3);
    return {
      body: `M${n(x + c)} ${n(y)}L${n(x + w - c)} ${n(y)}L${n(x + w)} ${n(y + h / 2)}L${n(x + w - c)} ${n(y + h)}L${n(x + c)} ${n(y + h)}L${n(x)} ${n(y + h / 2)}Z`,
    };
  }
  const r = shape === "actor" ? Math.min(h / 2, 14) : 3;
  return { body: roundRect(b, r) };
}

export function roundRect(b: Box, r: number): string {
  const { x, y, w, h } = b;
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rr === 0) return `M${n(x)} ${n(y)}H${n(x + w)}V${n(y + h)}H${n(x)}Z`;
  return [
    `M${n(x + rr)} ${n(y)}`,
    `H${n(x + w - rr)}`,
    `A${n(rr)} ${n(rr)} 0 0 1 ${n(x + w)} ${n(y + rr)}`,
    `V${n(y + h - rr)}`,
    `A${n(rr)} ${n(rr)} 0 0 1 ${n(x + w - rr)} ${n(y + h)}`,
    `H${n(x + rr)}`,
    `A${n(rr)} ${n(rr)} 0 0 1 ${n(x)} ${n(y + h - rr)}`,
    `V${n(y + rr)}`,
    `A${n(rr)} ${n(rr)} 0 0 1 ${n(x + rr)} ${n(y)}`,
    "Z",
  ].join("");
}

export function regionPath(p: RegionPlace): string {
  const r = 5 + (p.round ?? 0) * (Math.min(p.w, p.h) / 2 - 5);
  return roundRect(p, r);
}

export function regionLabel(p: RegionPlace): Point & { anchor: "start" | "middle" | "end" } {
  const anchor = p.label ?? "start";
  const r = (p.round ?? 0) * (Math.min(p.w, p.h) / 2);
  const inset = anchor === "middle" ? 0 : 12 + r * 0.35;
  const x = anchor === "start" ? p.x + inset : anchor === "end" ? p.x + p.w - inset : p.x + p.w / 2;
  const y = p.labelAt === "bottom" ? p.y + p.h - 9 : p.y + 17;
  return { x, y, anchor };
}

export function pieceText(b: Box, hasSub: boolean): { label: Point; sub: Point } {
  const cy = b.y + b.h / 2;
  return {
    label: { x: b.x + 12, y: hasSub ? cy - 2 : cy + 4.5 },
    sub: { x: b.x + 12, y: cy + 12 },
  };
}

export function markAt(b: Box): Point {
  return { x: b.x + b.w + 8, y: b.y + b.h / 2 + 3.5 };
}

function clip(b: Box, toward: Point): Point {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const hw = b.w / 2 + GAP;
  const hh = b.h / 2 + GAP;
  const tx = dx === 0 ? Infinity : hw / Math.abs(dx);
  const ty = dy === 0 ? Infinity : hh / Math.abs(dy);
  const t = Math.min(tx, ty);
  return { x: cx + dx * t, y: cy + dy * t };
}

export interface ArrowGeometry {
  d: string;
  mid: Point;
  start: Point;
  end: Point;
}

export function arrowGeometry(a: Box, b: Box, bend = 0): ArrowGeometry {
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const mx = (ca.x + cb.x) / 2;
  const my = (ca.y + cb.y) / 2;
  const len = Math.hypot(cb.x - ca.x, cb.y - ca.y) || 1;
  const nx = -(cb.y - ca.y) / len;
  const ny = (cb.x - ca.x) / len;
  const ctrl = { x: mx + nx * bend, y: my + ny * bend };
  const start = clip(a, bend ? ctrl : cb);
  const end = clip(b, bend ? ctrl : ca);
  if (!bend) {
    return { d: `M${n(start.x)} ${n(start.y)}L${n(end.x)} ${n(end.y)}`, mid: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }, start, end };
  }
  const mid = { x: 0.25 * start.x + 0.5 * ctrl.x + 0.25 * end.x, y: 0.25 * start.y + 0.5 * ctrl.y + 0.25 * end.y };
  return { d: `M${n(start.x)} ${n(start.y)}Q${n(ctrl.x)} ${n(ctrl.y)} ${n(end.x)} ${n(end.y)}`, mid, start, end };
}

export function arrowLabelAt(g: ArrowGeometry): Point & { anchor: "start" | "end" | "middle" } {
  const dx = g.end.x - g.start.x;
  const dy = g.end.y - g.start.y;
  const len = Math.hypot(dx, dy) || 1;
  if (Math.abs(dx) < Math.abs(dy) * 0.6) return { x: g.mid.x + 7, y: g.mid.y + 3.5, anchor: "start" };
  if (Math.abs(dy) < Math.abs(dx) * 0.15) return { x: g.mid.x, y: g.mid.y - 6, anchor: "middle" };
  const nx = dy / len;
  const ny = -dx / len;
  const side = ny < 0 ? 1 : -1;
  const ox = nx * side * 9;
  const oy = ny * side * 9;
  return { x: g.mid.x + ox, y: g.mid.y + oy + 3.5, anchor: ox >= 0 ? "start" : "end" };
}

export function hiddenBox(id: string, variants: readonly Variant[], key: "pieces" | "regions"): Box {
  for (const v of variants) {
    const b = v[key][id];
    if (b) return b;
  }
  return { x: 0, y: 0, w: 0, h: 0 };
}

export function arrowShown(arrow: Arrow, v: Variant): boolean {
  return v.arrows.includes(arrow.id) && Boolean(v.pieces[arrow.from]) && Boolean(v.pieces[arrow.to]);
}
