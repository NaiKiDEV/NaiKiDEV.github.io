import type { Vec3 } from "../../scene/types";

export const AT = {
  sw: [-6.6, 0, -10],
  data: [-6.6, 0, -10],
  core: [-1.4, 0, -10.4],
  hooks: [3.9, 0, -10.2],
  cache: [7.9, 0, -10],
  meteo: [-1.4, 4.6, -14.6],
} as const satisfies Record<string, Vec3>;

export function world(piece: keyof typeof AT, local: Vec3): [number, number, number] {
  const p = AT[piece];
  return [p[0] + local[0], p[1] + local[1], p[2] + local[2]];
}
