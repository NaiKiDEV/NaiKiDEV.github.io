import { Vector3, type PerspectiveCamera } from "three";
import type { BenchFit, BenchOrbit, BenchView } from "./types";

const RAD = Math.PI / 180;
const FOLLOW = 10;
const GLIDE = 4.5;
const SETTLED = 1e-4;
const DEFAULT_FOV = 30;
const DEFAULT_PADDING = 0.06;
const DEFAULT_MIN_PITCH = -80;
const DEFAULT_MAX_PITCH = 80;

export interface Orbit extends BenchOrbit {
  readonly enabled: boolean;
  update(dt: number): boolean;
  place(camera: PerspectiveCamera): void;
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function createOrbit(view: BenchView, reducedMotion: boolean): Orbit {
  const minPitch = (view.minPitch ?? DEFAULT_MIN_PITCH) * RAD;
  const maxPitch = (view.maxPitch ?? DEFAULT_MAX_PITCH) * RAD;
  const clampPitch = (p: number): number => Math.min(maxPitch, Math.max(minPitch, p));
  const target = new Vector3(...(view.target ?? [0, 0, 0]));
  const fov = view.fov ?? DEFAULT_FOV;
  const padding = view.padding ?? DEFAULT_PADDING;

  let yaw = (view.yaw ?? 0) * RAD;
  let pitch = clampPitch((view.pitch ?? 0) * RAD);
  let goalYaw = yaw;
  let goalPitch = pitch;
  let rate = FOLLOW;
  let aspect = 1;
  let zoom = 1;
  let goalZoom = 1;
  let wanted: BenchFit | null = null;

  const halfAngle = (): number => Math.min((fov * RAD) / 2, Math.atan(Math.tan((fov * RAD) / 2) * aspect));
  const fitDistance = (): number => (view.radius * (1 + padding)) / Math.sin(halfAngle());
  const zoomFor = (fit: BenchFit | null): number =>
    fit === null ? 1 : Math.min(1, ((fit.offset ?? 0) + (fit.radius * (1 + padding)) / Math.sin(halfAngle())) / fitDistance());

  function update(dt: number): boolean {
    const dy = goalYaw - yaw;
    const dp = goalPitch - pitch;
    const dz = Math.log(goalZoom / zoom);
    if (Math.abs(dy) < SETTLED && Math.abs(dp) < SETTLED && Math.abs(dz) < SETTLED) {
      yaw = goalYaw;
      pitch = goalPitch;
      zoom = goalZoom;
      return false;
    }
    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * rate);
    yaw += dy * k;
    pitch += dp * k;
    zoom *= Math.exp(dz * (reducedMotion ? 1 : 1 - Math.exp(-dt * GLIDE)));
    return true;
  }

  function place(camera: PerspectiveCamera): void {
    if (camera.aspect !== aspect) {
      aspect = camera.aspect;
      goalZoom = zoomFor(wanted);
    }
    const distance = fitDistance() * zoom;
    camera.fov = fov;
    camera.near = Math.max(distance - view.radius * 4, 0.01);
    camera.far = distance + view.radius * 4;
    camera.position.set(
      Math.cos(pitch) * Math.sin(yaw),
      Math.sin(pitch),
      Math.cos(pitch) * Math.cos(yaw),
    );
    camera.position.multiplyScalar(distance).add(target);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
  }

  return {
    enabled: view.orbit ?? true,
    get yaw() {
      return yaw / RAD;
    },
    get pitch() {
      return pitch / RAD;
    },
    turnTo(nextYaw, nextPitch, options) {
      goalYaw = yaw + wrapAngle(nextYaw * RAD - yaw);
      goalPitch = clampPitch(nextPitch * RAD);
      rate = GLIDE;
      if (options?.instant || reducedMotion) {
        yaw = goalYaw;
        pitch = goalPitch;
      }
    },
    nudge(dYaw, dPitch) {
      goalYaw += dYaw * RAD;
      goalPitch = clampPitch(goalPitch + dPitch * RAD);
      rate = FOLLOW;
    },
    zoomTo(fit, options) {
      wanted = fit;
      goalZoom = zoomFor(fit);
      if (options?.instant || reducedMotion) zoom = goalZoom;
    },
    update,
    place,
  };
}
