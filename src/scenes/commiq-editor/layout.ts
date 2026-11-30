
import type { Rect, Vec3 } from "../../scene/types";

export const TRAY = { x: 3.6, z: 2.2, w: 6.2, d: 2.4, depth: 0.85 } as const;

export const AT = {
  panels: [-4.8, 0, -2.4],
  stores: [-4.8, 0, 0.9],
  xterm: [-3.1, 0, 2.75],
  preload: [-0.4, 0, 0],
  main: [3.3, 0, -0.5],
  native: [TRAY.x, -TRAY.depth, TRAY.z],
  mcp: [3.0, 5.0, -7.0],
} as const satisfies Record<string, Vec3>;

export const WALL: Vec3 = [0.22, 3.5, 7.2];

export const PORTS = {
  ipc: [1.2, 0.4],
  pty: [0.55, 2.45],
  bounds: [1.9, -1.0],
  push: [2.65, -2.0],
} as const satisfies Record<string, readonly [number, number]>;

export const LAYOUT: readonly Rect[] = [
  { x: 0, y: 0.45, w: 0.5, h: 0.55 },
  { x: 0.5, y: 0.45, w: 0.5, h: 0.55 },
  { x: 0, y: 0, w: 0.35, h: 0.45 },
  { x: 0.35, y: 0, w: 0.65, h: 0.45 },
];

export const BROWSER_TILE = 1;

export function world(piece: keyof typeof AT, local: Vec3): [number, number, number] {
  const p = AT[piece];
  return [p[0] + local[0], p[1] + local[1], p[2] + local[2]];
}
