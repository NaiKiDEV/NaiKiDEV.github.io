import { Vector3 } from "three";
import type { Paint } from "./types";

export const PAINT_HEX: Record<Paint | "hot", string> = {
  upload: "#ffb23e",
  read: "#9ecbff",
  job: "#c3b2f2",
  hit: "#7fd1c7",
  fail: "#f28b82",
  hot: "#f28b82",
};

const toVector = (hex: string): Vector3 => {
  const n = Number.parseInt(hex.slice(1), 16);
  return new Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

export const PAINT: Record<Paint | "hot", Vector3> = {
  upload: toVector(PAINT_HEX.upload),
  read: toVector(PAINT_HEX.read),
  job: toVector(PAINT_HEX.job),
  hit: toVector(PAINT_HEX.hit),
  fail: toVector(PAINT_HEX.fail),
  hot: toVector(PAINT_HEX.hot),
};
