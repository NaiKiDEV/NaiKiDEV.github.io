import type { Vec3 } from "../../scene/types";

export const AT = {
  ui: [-4.5, 0, -1.5],
  loop: [-3.9, 0, 2.3],
  save: [-1.3, 0, 3.9],
  store: [0, 0, 0],
  economy: [2.2, 0, 3.4],
  bus: [2.9, 0, -1.95],
  scene: [6.6, 0, 0.55],
} as const satisfies Record<string, Vec3>;

export type PieceId = keyof typeof AT;

export const SERIES_AT: Vec3 = [-0.5, 0, 5.15];

export const YAW: Partial<Record<PieceId, number>> = {
  ui: 0.42,
  loop: 0.3,
};

export function world(piece: PieceId, local: Vec3): [number, number, number] {
  const yaw = YAW[piece] ?? 0;
  const [x, y, z] = local;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const p = AT[piece];
  return [p[0] + x * c + z * s, p[1] + y, p[2] - x * s + z * c];
}

export interface RouteShape {
  lift?: number;
  bend?: number;
  drop?: number;
  rise?: number;
}

export function route(a: Vec3, b: Vec3, shape: RouteShape = {}): Vec3[] {
  const { lift = 0.4, bend = 0, drop = 0, rise = 0 } = shape;
  const start: Vec3 = rise > 0 ? [a[0], a[1] + rise, a[2]] : a;
  const end: Vec3 = drop > 0 ? [b[0], b[1] + drop, b[2]] : b;
  const dx = end[0] - start[0];
  const dz = end[2] - start[2];
  const length = Math.hypot(dx, dz) || 1;
  const side = [-dz / length, dx / length];
  const at = (t: number): Vec3 => {
    const arch = Math.sin(Math.PI * t);
    return [start[0] + dx * t + side[0] * bend * arch, start[1] + (end[1] - start[1]) * t + lift * arch, start[2] + dz * t + side[1] * bend * arch];
  };
  return [a, ...(rise > 0 ? [start] : []), at(0.33), at(0.67), ...(drop > 0 ? [end] : []), b];
}
