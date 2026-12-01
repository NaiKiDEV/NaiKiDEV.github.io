import type { Vec3 } from "../../scene/types";

export const AT = {
  ssh: [-7.3, 0, 1.4],
  server: [-3.5, 0, 1.4],
  ui: [1.3, 0, 1.6],
  profiles: [-3.0, 0, -2.7],
  hub: [2.0, 0, -2.6],
} as const satisfies Record<string, Vec3>;

export type PieceId = keyof typeof AT;

export function world(piece: PieceId, local: Vec3): [number, number, number] {
  const p = AT[piece];
  return [p[0] + local[0], p[1] + local[1], p[2] + local[2]];
}
