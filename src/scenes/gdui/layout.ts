import type { Vec3 } from "../../scene/types";

export const AT = {
  showcase: [-6.5, 0, -1.7],
  game: [-6.3, 0, 2.4],
  react: [-2.7, 0, 0.2],
  logic: [0.6, 0, -1.9],
  halftone: [4.7, 0, -1.9],
  tokens: [0.6, 0, 2.2],
  skins: [4.7, 0, 2.2],
} as const satisfies Record<string, Vec3>;

export const CORE = { center: [3.05, 1.7, 0.15] as Vec3, size: [8.9, 3.4, 7.7] as Vec3 };

export function world(piece: keyof typeof AT, local: Vec3): [number, number, number] {
  const p = AT[piece];
  return [p[0] + local[0], p[1] + local[1], p[2] + local[2]];
}

export const shared = {
  harvested: 2,
  sweeping: false,
  snapshots: 0,
  pair: -1,
  classQueue: [] as number[],
};

export function resetShared(): void {
  shared.harvested = 2;
  shared.sweeping = false;
  shared.pair = -1;
  shared.classQueue.length = 0;
}
