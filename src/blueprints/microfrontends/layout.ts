import type { Box, Route } from "../kit/types";
import type { PartId, VariantId } from "./model";

export const AXIS = 0.87;
export const SHELL: Box = { x: 9, y: 248, w: 702, h: 99 };

const column = (i: number, y: number, h: number): Box => ({ x: 9 + i * 184, y, w: 150, h });

export function columns(y: number, h: number): Record<PartId, Box> {
  return { events: column(0, y, h), seats: column(1, y, h), checkout: column(2, y, h), account: column(3, y, h) };
}

export const onPage: Record<PartId, Box> = {
  events: { x: 14, y: 389, w: 144, h: 104 },
  seats: { x: 178, y: 389, w: 144, h: 104 },
  checkout: { x: 398, y: 389, w: 144, h: 104 },
  account: { x: 562, y: 389, w: 144, h: 104 },
};

export function axisOf(box: Box): number {
  return box.x + box.w * AXIS;
}

export function axes(variant: VariantId): number[] {
  const boxes = Object.values(variant === "fragments" ? onPage : columns(0, 0));
  return boxes.map((b) => axisOf(b) - SHELL.x - 12);
}

export function down(from: Box, to: Box): Route {
  return { out: "bottom", in: "top", outAt: (axisOf(to) - from.x) / from.w, inAt: AXIS };
}

export function across(from: Box, to: Box, y: number): Route {
  const at = (b: Box): number => (y - b.y) / b.h;
  return from.x < to.x ? { out: "right", in: "left", outAt: at(from), inAt: at(to), mid: 0 } : { out: "left", in: "right", outAt: at(from), inAt: at(to), mid: 0 };
}

export function along(from: Box, to: Box, x: number): Route {
  const at = (b: Box): number => (x - b.x) / b.w;
  return from.y < to.y ? { out: "bottom", in: "top", outAt: at(from), inAt: at(to), mid: 0 } : { out: "top", in: "bottom", outAt: at(from), inAt: at(to), mid: 0 };
}

export function straight(from: Box, to: Box): Route {
  return { out: "bottom", in: "top", outAt: AXIS, inAt: (axisOf(from) - to.x) / to.w };
}
