import type { MarkFrame } from "./marks";
import type { Face, Seat } from "./types";
import type { Vec3 } from "../../scene/types";

interface GridOptions {
  columns: number;
  rows: number;
  width: number;
  depth: number;
  centre: Vec3;
  face?: Face;
  fill?: number;
}

export function grid({ columns, rows, width, depth, centre, face = "top", fill = 0.74 }: GridOptions): Seat[] {
  const [stepX, stepY] = [width / columns, depth / rows];
  const side = Math.min(stepX, stepY) * fill;
  return Array.from({ length: columns * rows }, (_, i): Seat => {
    const x = centre[0] - width / 2 + stepX * ((i % columns) + 0.5);
    const down = -depth / 2 + stepY * (Math.floor(i / columns) + 0.5);
    return {
      at: face === "top" ? [x, centre[1], centre[2] + down] : [x, centre[1] - down, centre[2]],
      width: Math.min(side * 1.5, stepX * fill),
      height: Math.min(side * 1.5, stepY * fill),
      face,
    };
  });
}

export function circle(count: number, radius: number, y: number, side: number, turn = 0): Seat[] {
  return Array.from({ length: count }, (_, i): Seat => {
    const angle = turn + (i / count) * Math.PI * 2;
    return { at: [Math.cos(angle) * radius, y, Math.sin(angle) * radius], width: side, height: side, face: "top" };
  });
}

export function frameOf(seat: Seat): MarkFrame {
  const [w, h] = [seat.width / 2, seat.height / 2];
  const [c, s] = [Math.cos(seat.turn ?? 0), Math.sin(seat.turn ?? 0)];
  return { centre: seat.at, across: [c * w, 0, -s * w], up: seat.face === "top" ? [-s * h, 0, -c * h] : [0, h, 0] };
}

export interface Packing {
  columns: number;
  rows: number;
  pitch: number;
}

export function packInto(count: number, width: number, depth: number, loosest: number): Packing {
  let pitch = Math.min(Math.sqrt((width * depth) / Math.max(count, 1)), loosest);
  for (let i = 0; i < 40; i++) {
    const columns = Math.max(1, Math.floor(width / pitch + 1e-6));
    const rows = Math.ceil(count / columns);
    if (rows * pitch <= depth + 1e-6) return { columns, rows, pitch };
    pitch *= 0.98;
  }
  return { columns: Math.ceil(Math.sqrt(count)), rows: Math.ceil(Math.sqrt(count)), pitch };
}
