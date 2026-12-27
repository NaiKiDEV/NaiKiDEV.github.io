import { Vector3 } from "three";
import type { Spot } from "./types";

const YAW = 0.42;
const PITCH = { wide: 0.92, tall: 1.02 };
const COS = Math.cos(YAW);
const SIN = Math.sin(YAW);

export const GOLDEN = Math.PI * (3 - Math.sqrt(5));
export const FACING = YAW;

export type Format = "wide" | "tall";

export const onGround = ([across, down]: Spot): { x: number; z: number } => ({ x: across * COS + down * SIN, z: down * COS - across * SIN });

export function viewDirection(format: Format): Vector3 {
  const flat = Math.cos(PITCH[format]);
  return new Vector3(-SIN * flat, -Math.sin(PITCH[format]), -COS * flat);
}
