import { Vector3, type Box3, type PerspectiveCamera } from "three";
import type { ScreenInsets } from "../../scene/types";

const UP = new Vector3(0, 1, 0);
const PADDING = 1.12;
const MIN_DISTANCE = 6;
const MAX_DISTANCE = 90;
const PASSES = 8;
const WIDE_FOV = 30;
const NARROW_FOV = 38;
const NARROW = 820;

export interface Pose {
  position: Vector3;
  target: Vector3;
}

interface Basis {
  dir: Vector3;
  right: Vector3;
  up: Vector3;
  tanH: number;
  tanV: number;
}

export function applyInsets(camera: PerspectiveCamera, width: number, height: number, insets: ScreenInsets): { freeW: number; freeH: number } {
  const dx = (insets.left - insets.right) / 2;
  const dy = (insets.top - insets.bottom) / 2;
  const fullW = width + 2 * Math.abs(dx);
  const fullH = height + 2 * Math.abs(dy);
  camera.fov = width > NARROW ? WIDE_FOV : NARROW_FOV;
  camera.aspect = fullW / fullH;
  camera.setViewOffset(fullW, fullH, Math.abs(dx) - dx, Math.abs(dy) - dy, width, height);
  camera.updateProjectionMatrix();
  const freeW = Math.max(width - insets.left - insets.right, width * 0.3);
  const freeH = Math.max(height - insets.top - insets.bottom, height * 0.3);
  return { freeW: freeW / fullW, freeH: freeH / fullH };
}

function corners(box: Box3): Vector3[] {
  return Array.from({ length: 8 }, (_, i) => new Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
}

function refit(points: readonly Vector3[], target: Vector3, distance: number, b: Basis): number {
  const eye = target.clone().addScaledVector(b.dir, -distance);
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  const rel = new Vector3();
  for (const point of points) {
    rel.copy(point).sub(eye);
    const depth = Math.max(rel.dot(b.dir), 0.1);
    const x = rel.dot(b.right) / (depth * b.tanH);
    const y = rel.dot(b.up) / (depth * b.tanV);
    [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
  }
  target.addScaledVector(b.right, ((x0 + x1) / 2) * b.tanH * distance).addScaledVector(b.up, ((y0 + y1) / 2) * b.tanV * distance);
  const span = Math.max(x1 - x0, y1 - y0) / 2;
  return Math.min(Math.max(distance * span, MIN_DISTANCE), MAX_DISTANCE);
}

export function fitBox(camera: PerspectiveCamera, box: Box3, direction: Vector3, free: { freeW: number; freeH: number }): Pose {
  const dir = direction.clone().normalize();
  const right = new Vector3().crossVectors(dir, UP).normalize();
  const tan = Math.tan((camera.fov * Math.PI) / 360) / PADDING;
  const basis: Basis = { dir, right, up: new Vector3().crossVectors(right, dir).normalize(), tanH: tan * camera.aspect * free.freeW, tanV: tan * free.freeH };
  const points = corners(box);
  const target = box.getCenter(new Vector3());
  let distance = MIN_DISTANCE * 2;
  for (let i = 0; i < PASSES; i++) distance = refit(points, target, distance, basis);
  return { position: target.clone().addScaledVector(dir, -distance), target };
}
