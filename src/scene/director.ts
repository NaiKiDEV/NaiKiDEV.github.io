
import { PerspectiveCamera, Vector3, type Box3 } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Spot } from "./arrival";
import type { ScreenInsets, Shot } from "./types";

const FOV = 30;
const NARROW_FOV = 38;
const NARROW = 820; 
const GLIDE_SECONDS = 1.6;
const IDLE_AFTER = 5; 
const SWAY = 0.22; 
const DESIGN_ASPECT = 1.35;
const MAX_PULLBACK = 2.6;
const FRAME_PADDING = 1.08;
const MAX_DISTANCE = 48;
const MAX_PAN = 9;

export interface Director {
  camera: PerspectiveCamera;
  controls: OrbitControls;
  glideTo(shot: Shot, seconds?: number): void;
  frame(box: Box3, direction?: Vector3, fill?: number, perspective?: boolean, seconds?: number): void;
  gliding(): boolean;
  measure(box: Box3): Spot;
  match(box: Box3, direction: Vector3, spot: Spot): void;
  viewDirection(target: Vector3): Vector3;
  setIdle(idle: boolean): void;
  zoomOutRatio(): number;
  holdInput(): void;
  update(dt: number): void;
  resize(width: number, height: number, insets: ScreenInsets): void;
}

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function createDirector(dom: HTMLElement, start: Shot, reducedMotion: boolean): Director {
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 200);
  camera.position.set(...start.position);
  const controls = new OrbitControls(camera, dom);
  controls.target.set(...start.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 3;
  controls.maxDistance = MAX_DISTANCE;
  controls.minPolarAngle = 0.2;
  controls.maxPolarAngle = 1.42;
  controls.rotateSpeed = 0.6;
  controls.zoomSpeed = 0.7;
  controls.panSpeed = 0.6;
  controls.screenSpacePanning = true;
  controls.update();

  let glide: { from: Shot; to: Shot; t: number; seconds: number } | null = null;
  const fromPos = new Vector3();
  const fromTarget = new Vector3();
  const toPos = new Vector3();
  const toTarget = new Vector3();

  const free = { width: 1, height: 1, aspect: 1, pullback: 1 };
  const axis = { x: 0, y: 0, height: 1 };

  const pulledBack = (shot: Shot): Shot => {
    const t = new Vector3(...shot.target);
    const p = new Vector3(...shot.position).sub(t).multiplyScalar(free.pullback).add(t);
    return { position: p.toArray(), target: shot.target };
  };

  type Request = { kind: "shot"; shot: Shot } | { kind: "frame"; box: Box3; direction?: Vector3; fill: number; perspective: boolean };
  let lastRequest: Request | null = null;
  let touched = false;

  let still = 0;
  let idleAllowed = false;
  let swayCentre: number | null = null;
  let settled = camera.position.distanceTo(controls.target);
  const anchor = controls.target.clone();
  const strayed = new Vector3();
  const settle = (): void => {
    settled = camera.position.distanceTo(controls.target);
    anchor.copy(controls.target);
  };
  let holding = false;

  controls.addEventListener("start", () => {
    if (glide) settle();
    glide = null;
    touched = true;
    still = 0;
    swayCentre = null;
    controls.autoRotate = false;
  });

  function glideExact(shot: Shot, seconds = GLIDE_SECONDS): void {
    if (reducedMotion) {
      camera.position.set(...shot.position);
      controls.target.set(...shot.target);
      controls.update();
      settle();
      return;
    }
    glide = { from: { position: camera.position.toArray(), target: controls.target.toArray() }, to: shot, t: 0, seconds };
    still = 0;
  }

  const corner = new Vector3();
  const centre = new Vector3();
  const right = new Vector3();
  const up = new Vector3();
  function frame(box: Box3, direction?: Vector3, fill = 1, perspective = false, seconds?: number): void {
    if (box.isEmpty()) return;
    touched = false;
    lastRequest = { kind: "frame", box: box.clone(), direction: direction?.clone(), fill, perspective };
    const dir = (direction ?? viewDirection(new Vector3())).clone().normalize();
    right.crossVectors(dir, camera.up).normalize();
    up.crossVectors(right, dir).normalize();
    box.getCenter(centre);
    const tanV = (Math.tan((camera.fov * Math.PI) / 360) * free.height * fill) / FRAME_PADDING;
    const tanH = (Math.tan((camera.fov * Math.PI) / 360) * camera.aspect * free.width * fill) / FRAME_PADDING;
    let distance = controls.minDistance;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(centre);
      const depth = perspective ? -corner.dot(dir) : corner.dot(dir);
      distance = Math.max(distance, depth + Math.abs(corner.dot(right)) / tanH, depth + Math.abs(corner.dot(up)) / tanV);
    }
    distance = Math.min(distance, MAX_DISTANCE);
    const position = centre.clone().addScaledVector(dir, -distance);
    glideExact({ position: position.toArray(), target: centre.toArray() }, seconds);
  }

  const diagonal = new Vector3();
  const unitsPerPixel = (distance: number): number => (2 * distance * Math.tan((camera.fov * Math.PI) / 360)) / axis.height;

  function measure(box: Box3): Spot {
    const dir = viewDirection(new Vector3());
    right.crossVectors(dir, camera.up).normalize();
    up.crossVectors(right, dir).normalize();
    const offset = box.getCenter(centre).sub(camera.position);
    const scale = unitsPerPixel(offset.dot(dir));
    return { x: axis.x + offset.dot(right) / scale, y: axis.y - offset.dot(up) / scale, span: box.getSize(diagonal).length() / scale };
  }

  function match(box: Box3, direction: Vector3, spot: Spot): void {
    const dir = direction.clone().normalize();
    right.crossVectors(dir, camera.up).normalize();
    up.crossVectors(right, dir).normalize();
    const scale = box.getSize(diagonal).length() / spot.span;
    const distance = scale / unitsPerPixel(1);
    box.getCenter(centre).addScaledVector(right, (axis.x - spot.x) * scale).addScaledVector(up, (spot.y - axis.y) * scale);
    glide = null;
    controls.target.copy(centre);
    camera.position.copy(centre).addScaledVector(dir, -distance);
    controls.update();
    settle();
  }

  function viewDirection(target: Vector3): Vector3 {
    return target.copy(controls.target).sub(camera.position).normalize();
  }

  function sway(dt: number): void {
    still += dt;
    const swaying = idleAllowed && glide === null && still > IDLE_AFTER;
    if (!swaying) {
      controls.autoRotate = false;
      swayCentre = null;
      return;
    }
    const azimuth = controls.getAzimuthalAngle();
    swayCentre ??= azimuth;
    const off = Math.atan2(Math.sin(azimuth - swayCentre), Math.cos(azimuth - swayCentre));
    if (!controls.autoRotate) {
      controls.autoRotate = true;
      controls.autoRotateSpeed = 0.18;
    }
    if (off > SWAY) controls.autoRotateSpeed = Math.abs(controls.autoRotateSpeed);
    if (off < -SWAY) controls.autoRotateSpeed = -Math.abs(controls.autoRotateSpeed);
  }

  function update(dt: number): void {
    if (holding && !glide) {
      holding = false;
      controls.enabled = true;
    }
    sway(dt);
    if (glide) {
      glide.t = Math.min(glide.t + dt / glide.seconds, 1);
      const e = easeInOut(glide.t);
      fromPos.set(...glide.from.position);
      fromTarget.set(...glide.from.target);
      toPos.set(...glide.to.position);
      toTarget.set(...glide.to.target);
      controls.target.lerpVectors(fromTarget, toTarget, e);
      camera.position.lerpVectors(fromPos, toPos, e);
      camera.position.y += Math.sin(e * Math.PI) * fromPos.distanceTo(toPos) * 0.08;
      if (glide.t >= 1) {
        glide = null;
        controls.update(dt);
        settle();
        return;
      }
    }
    controls.update(dt);
    if (!glide) keepInReach();
  }

  function keepInReach(): void {
    strayed.subVectors(controls.target, anchor);
    const excess = strayed.length() - MAX_PAN;
    if (excess <= 0) return;
    strayed.setLength(excess);
    controls.target.sub(strayed);
    camera.position.sub(strayed);
  }

  function resize(width: number, height: number, insets: ScreenInsets): void {
    const freeW = Math.max(width - insets.left - insets.right, width * 0.35);
    const freeH = Math.max(height - insets.top - insets.bottom, height * 0.35);
    const dx = (insets.left - insets.right) / 2;
    const dy = (insets.top - insets.bottom) / 2;
    const fullW = width + 2 * Math.abs(dx);
    const fullH = height + 2 * Math.abs(dy);
    camera.fov = width > NARROW ? FOV : NARROW_FOV;
    camera.aspect = fullW / fullH;
    camera.setViewOffset(fullW, fullH, Math.abs(dx) - dx, Math.abs(dy) - dy, width, height);
    camera.updateProjectionMatrix();
    axis.x = width / 2 + dx;
    axis.y = height / 2 + dy;
    axis.height = fullH;

    free.width = freeW / fullW;
    free.height = freeH / fullH;
    free.aspect = freeW / freeH;
    const nextPullback = Math.min(Math.max((fullH / freeH) * Math.max(1, DESIGN_ASPECT / free.aspect), 1), MAX_PULLBACK);
    if (Math.abs(nextPullback - free.pullback) > 1e-3) {
      const offset = camera.position.clone().sub(controls.target).multiplyScalar(nextPullback / free.pullback);
      camera.position.copy(controls.target).add(offset);
      free.pullback = nextPullback;
      controls.maxDistance = MAX_DISTANCE * free.pullback;
    }
    if (lastRequest && !touched) {
      const request = lastRequest;
      const before = glide;
      if (request.kind === "shot") glideExact(pulledBack(request.shot));
      else frame(request.box, request.direction, request.fill, request.perspective);
      const after = glide;
      if (before && after) glide = { ...before, to: after.to };
      else if (after) {
        const { to } = after;
        glide = null;
        camera.position.set(...to.position);
        controls.target.set(...to.target);
        controls.update();
        settle();
      }
    }
  }

  return {
    camera,
    controls,
    glideTo: (shot, seconds) => {
      lastRequest = { kind: "shot", shot };
      touched = false;
      glideExact(pulledBack(shot), seconds);
    },
    frame,
    gliding: () => glide !== null,
    measure,
    match,
    viewDirection,
    setIdle: (idle) => {
      idleAllowed = idle;
    },
    zoomOutRatio: () => (glide ? 1 : camera.position.distanceTo(controls.target) / settled),
    holdInput: () => {
      holding = true;
      controls.enabled = false;
    },
    update,
    resize,
  };
}
