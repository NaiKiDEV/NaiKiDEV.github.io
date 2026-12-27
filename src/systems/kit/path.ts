import type { SystemPiece } from "./types";

const PORT_Y = 0.3;
const GAP = 0.14;
const ARCH = { least: 0.12, perUnit: 0.035 };

export interface Spot2 {
  x: number;
  z: number;
}

export interface Standing extends Spot2 {
  spec: Pick<SystemPiece, "footprint" | "round">;
}

function reach({ x, z, spec }: Standing, towardX: number, towardZ: number): Spot2 {
  const [dx, dz] = [towardX - x, towardZ - z];
  const len = Math.hypot(dx, dz) || 1;
  const [w, d] = spec.footprint;
  const edge = spec.round ? w / 2 : Math.min(Math.abs(dx) > 1e-6 ? w / 2 / Math.abs(dx / len) : Infinity, Math.abs(dz) > 1e-6 ? d / 2 / Math.abs(dz / len) : Infinity);
  const r = Math.min(edge + GAP, len * 0.48);
  return { x: x + (dx / len) * r, z: z + (dz / len) * r };
}

export const bendOf = (a: Spot2, b: Spot2, via: Spot2 | null): Spot2 => (via ? { x: via.x - (a.x + b.x) / 2, z: via.z - (a.z + b.z) / 2 } : { x: 0, z: 0 });

export function wirePath(a: Standing, b: Standing, bend: Spot2, lift: number | undefined, count: number, visit: (i: number, x: number, y: number, z: number) => void): void {
  const [cx, cz] = [(a.x + b.x) / 2 + bend.x * 2, (a.z + b.z) / 2 + bend.z * 2];
  const start = reach(a, cx, cz);
  const end = reach(b, cx, cz);
  const arch = lift ?? ARCH.least + Math.hypot(start.x - end.x, start.z - end.z) * ARCH.perUnit;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const s = 1 - t;
    visit(i, s * s * start.x + 2 * s * t * cx + t * t * end.x, PORT_Y + arch * 4 * s * t, s * s * start.z + 2 * s * t * cz + t * t * end.z);
  }
}
