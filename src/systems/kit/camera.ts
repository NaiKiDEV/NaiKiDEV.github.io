import { Vector3, type PerspectiveCamera } from "three";
import type { ScreenInsets } from "../../scene/types";

const UP = new Vector3(0, 1, 0);
const WIDE_FOV = 30;
const NARROW_FOV = 34;
const NARROW = 820;
const PASSES = 16;
const START = 40;
const LEAST = 6;
const MOST = 120;

export interface Pose {
  position: Vector3;
  target: Vector3;
}

export interface Lens {
  scale: number;
  centreX: number;
  centreY: number;
  freeW: number;
  freeH: number;
}

export interface Pad {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Bulk {
  points: readonly Vector3[];
  pad: Pad;
}

export interface Projector {
  (point: Vector3, out: { x: number; y: number }): void;
}

export function fitLens(camera: PerspectiveCamera, width: number, height: number, insets: ScreenInsets): Lens {
  const dx = (insets.left - insets.right) / 2;
  const dy = (insets.top - insets.bottom) / 2;
  const fullW = width + 2 * Math.abs(dx);
  const fullH = height + 2 * Math.abs(dy);
  camera.fov = width > NARROW ? WIDE_FOV : NARROW_FOV;
  camera.aspect = fullW / fullH;
  camera.setViewOffset(fullW, fullH, Math.abs(dx) - dx, Math.abs(dy) - dy, width, height);
  camera.updateProjectionMatrix();
  return {
    scale: fullH / 2 / Math.tan((camera.fov * Math.PI) / 360),
    centreX: width / 2 + dx,
    centreY: height / 2 + dy,
    freeW: Math.max(width - insets.left - insets.right, width * 0.3),
    freeH: Math.max(height - insets.top - insets.bottom, height * 0.3),
  };
}

export function projector(pose: Pose, lens: Lens): Projector {
  const dir = pose.target.clone().sub(pose.position).normalize();
  const right = new Vector3().crossVectors(dir, UP).normalize();
  const up = new Vector3().crossVectors(right, dir).normalize();
  const rel = new Vector3();
  return (point, out) => {
    rel.copy(point).sub(pose.position);
    const k = lens.scale / Math.max(rel.dot(dir), 0.1);
    out.x = lens.centreX + rel.dot(right) * k;
    out.y = lens.centreY - rel.dot(up) * k;
  };
}

export function fitPose(bulks: readonly Bulk[], direction: Vector3, lens: Lens): { pose: Pose; distance: number } {
  const dir = direction.clone().normalize();
  const right = new Vector3().crossVectors(dir, UP).normalize();
  const up = new Vector3().crossVectors(right, dir).normalize();
  const target = new Vector3();
  let distance = START;
  const pose = (): Pose => ({ position: target.clone().addScaledVector(dir, -distance), target: target.clone() });
  const at = { x: 0, y: 0 };
  for (let pass = 0; pass < PASSES; pass++) {
    const project = projector(pose(), lens);
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    let [pl, pr, pt, pb] = [0, 0, 0, 0];
    for (const { points, pad } of bulks) {
      for (const point of points) {
        project(point, at);
        if (at.x - pad.left < x0) [x0, pl] = [at.x - pad.left, pad.left];
        if (at.x + pad.right > x1) [x1, pr] = [at.x + pad.right, pad.right];
        if (at.y - pad.top < y0) [y0, pt] = [at.y - pad.top, pad.top];
        if (at.y + pad.bottom > y1) [y1, pb] = [at.y + pad.bottom, pad.bottom];
      }
    }
    const perPixel = distance / lens.scale;
    target.addScaledVector(right, ((x0 + x1) / 2 - lens.centreX) * perPixel).addScaledVector(up, -((y0 + y1) / 2 - lens.centreY) * perPixel);
    const wide = (x1 - x0 - pl - pr) / Math.max(lens.freeW - pl - pr, 40);
    const tall = (y1 - y0 - pt - pb) / Math.max(lens.freeH - pt - pb, 40);
    distance = Math.min(Math.max(distance * Math.max(wide, tall), LEAST), MOST);
  }
  return { pose: pose(), distance };
}
