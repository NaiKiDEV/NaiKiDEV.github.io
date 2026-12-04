import type { Vec3 } from "../../../scene/types";

export const PLATE = { w: 9.6, d: 3.6, t: 0.14, x: 0.8 } as const;

export const LEVEL = {
  presentation: { y: 4.4, z: -2.6 },
  logic: { y: 2.8, z: 0 },
  services: { y: 1.2, z: 2.6 },
} as const;

export type Level = keyof typeof LEVEL;

const top = (level: Level): number => LEVEL[level].y + PLATE.t;
const row = (level: Level): number => LEVEL[level].z + 0.3;

export const AT = {
  presentation: [PLATE.x, LEVEL.presentation.y, LEVEL.presentation.z],
  logic: [PLATE.x, LEVEL.logic.y, LEVEL.logic.z],
  services: [PLATE.x, LEVEL.services.y, LEVEL.services.z],
  views: [-2.2, top("presentation"), row("presentation")],
  hook: [1.6, top("presentation"), row("presentation")],
  rules: [-2.2, top("logic"), row("logic")],
  usecase: [1.6, top("logic"), row("logic")],
  state: [4.0, top("logic"), row("logic")],
  port: [1.6, top("logic"), LEVEL.logic.z + PLATE.d / 2 - 0.18],
  api: [1.6, top("services"), row("services")],
  http: [4.1, top("services"), row("services")],
  server: [4.1, 0, 6.2],
} as const satisfies Record<string, Vec3>;

export type PieceId = keyof typeof AT;

export const LAYERED: readonly PieceId[] = ["presentation", "logic", "services", "views", "hook", "state", "usecase", "rules", "port", "api", "http", "server"];

export function without(...ids: readonly PieceId[]): PieceId[] {
  return LAYERED.filter((id) => !ids.includes(id));
}

export function only(...ids: readonly PieceId[]): PieceId[] {
  return LAYERED.filter((id) => ids.includes(id));
}
