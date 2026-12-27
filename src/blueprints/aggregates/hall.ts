import { PER_ROW, ROWS } from "./domain";
import { SEATS } from "./seed";

const AISLE = 0.8;
const CURVE = 1.1;
const LAST_LEFT = 6;
const LAST_MIDDLE = 18;

interface Spot {
  readonly x: number;
  readonly y: number;
}

interface HallShape {
  readonly pitch: number;
  readonly w: number;
  readonly h: number;
  readonly spots: readonly Spot[];
}

const n = (v: number): string => (Math.round(v * 100) / 100).toString();

function bend(x: number, w: number, pitch: number): number {
  const t = (x - w / 2) / (w / 2);
  return CURVE * pitch * (1 - t * t);
}

export function hallShape(pitch: number): HallShape {
  const w = (PER_ROW + 2 * AISLE) * pitch;
  const spots = SEATS.map((_, i) => {
    const seat = i % PER_ROW;
    const aisles = (seat >= LAST_LEFT ? 1 : 0) + (seat >= LAST_MIDDLE ? 1 : 0);
    const x = (seat + 0.5 + aisles * AISLE) * pitch;
    return { x, y: (Math.floor(i / PER_ROW) + 0.5) * pitch + bend(x, w, pitch) };
  });
  return { pitch, w, h: (ROWS.length + CURVE) * pitch, spots };
}

export function squares(hall: HallShape, plan: string, code: string, size: number): string {
  let d = "";
  for (let i = 0; i < plan.length; i++) {
    if (plan[i] !== code) continue;
    const { x, y } = hall.spots[i]!;
    d += `M${n(x - size / 2)} ${n(y - size / 2)}h${n(size)}v${n(size)}h${n(-size)}z`;
  }
  return d;
}

export function crosses(hall: HallShape, plan: string, code: string, size: number): string {
  let d = "";
  for (let i = 0; i < plan.length; i++) {
    if (plan[i] !== code) continue;
    const { x, y } = hall.spots[i]!;
    const r = size / 2;
    d += `M${n(x - r)} ${n(y - r)}L${n(x + r)} ${n(y + r)}M${n(x + r)} ${n(y - r)}L${n(x - r)} ${n(y + r)}`;
  }
  return d;
}

function curve(hall: HallShape, y: number, from: number, to: number): string {
  const steps = 12;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const x = from + ((to - from) * i) / steps;
    return `${n(x)} ${n(y + bend(x, hall.w, hall.pitch))}`;
  }).join("L");
}

export function hallOutline(hall: HallShape, pad: number): string {
  return `M${curve(hall, -pad, -pad, hall.w + pad)}L${curve(hall, ROWS.length * hall.pitch + pad, hall.w + pad, -pad)}Z`;
}

export function stageLine(hall: HallShape, above: number): string {
  return `M${curve(hall, -above, hall.w * 0.22, hall.w * 0.78)}`;
}

export function runs(indices: readonly number[]): number[][] {
  const out: number[][] = [];
  for (const i of [...indices].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && last[last.length - 1] === i - 1 && i % PER_ROW !== 0) last.push(i);
    else out.push([i]);
  }
  return out;
}

export function ring(hall: HallShape, run: readonly number[], pad: number): string {
  const r = hall.pitch / 2 + pad;
  const spots = run.map((i) => hall.spots[i]!);
  const first = spots[0]!;
  const last = spots[spots.length - 1]!;
  const top = [`${n(first.x - r)} ${n(first.y - r)}`, ...spots.map((s) => `${n(s.x)} ${n(s.y - r)}`), `${n(last.x + r)} ${n(last.y - r)}`];
  const bottom = [`${n(last.x + r)} ${n(last.y + r)}`, ...[...spots].reverse().map((s) => `${n(s.x)} ${n(s.y + r)}`), `${n(first.x - r)} ${n(first.y + r)}`];
  return `M${[...top, ...bottom].join("L")}Z`;
}

export const indicesOf = (plan: string, not: string): number[] => [...plan].flatMap((c, i) => (c === not ? [] : [i]));

export function rowGap(hall: HallShape, index: number, below: boolean): { d: string; end: Spot } {
  const spot = hall.spots[index]!;
  const row = Math.floor(index / PER_ROW) + (below ? 1 : 0);
  const from = spot.x + hall.pitch / 2;
  const to = hall.w + hall.pitch * 0.6;
  return { d: `M${curve(hall, row * hall.pitch, from, to)}`, end: { x: to, y: row * hall.pitch + bend(to, hall.w, hall.pitch) } };
}
