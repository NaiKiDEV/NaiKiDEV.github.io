import type { Vec3 } from "../../scene/types";

export const TIER = 0.5;

export const AT = {
  bg: [0.9, TIER * 4, -6.4],
  value: [0.9, TIER * 3, -3.6],
  timeout: [-2.0, TIER * 2, -0.6],
  cancel: [3.8, TIER * 2, -0.6],
  step: [-2.0, TIER, 2.6],
  apis: [0.7, 0, 5.6],
} as const satisfies Record<string, Vec3>;

export type PieceId = keyof typeof AT;

export const SIGNAL_Y = 0.3;

export const UNIT = { w: 2.0, h: 0.4, d: 1.5, plinth: 0.08 } as const;

export const UNIT_TOP = UNIT.plinth + UNIT.h;

export const OUT_REACH = 0.8;

export const INLET_REACH = 0.4;

export const DEADLINE_RATE = 0.26;

export const BUDGET_SECONDS = 8;

export const ASKED_SECONDS = 10;

export const DIAL_SECONDS = 12;

export function world(piece: PieceId, local: Vec3): [number, number, number] {
  const p = AT[piece];
  return [p[0] + local[0], p[1] + local[1], p[2] + local[2]];
}

export function between(a: Vec3, b: Vec3, t: number, lift: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + lift, a[2] + (b[2] - a[2]) * t];
}
