import type { Vec3 } from "../../scene/types";

export const AT = {
  store: [0, 0, 0],
  ui: [-5.0, 0, 2.5],
  handlers: [-2.3, 0, -3.5],
  bus: [3.4, 0, -4.6],
  plugins: [0.9, 0, 3.7],
  devtools: [5.6, 0, 0.9],
} as const satisfies Record<string, Vec3>;

export type PieceId = keyof typeof AT;

export function world(piece: PieceId, local: Vec3): [number, number, number] {
  const p = AT[piece];
  return [p[0] + local[0], p[1] + local[1], p[2] + local[2]];
}

export const run = {
  suspended: false,
  failing: false,
  denied: 0,
  restored: 0,
  failures: 0,
  chain: -1,
};

export function resetRun(): void {
  run.suspended = false;
  run.failing = false;
  run.chain = -1;
}
