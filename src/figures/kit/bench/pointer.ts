import { Raycaster, Vector2, type Intersection, type Object3D, type PerspectiveCamera, type Ray } from "three";
import type { Orbit } from "./orbit";
import type { BenchPointer, DragHandlers } from "./types";

const ORBIT_DEGREES_PER_HEIGHT = 140;
const KEY_STEP = 12;
const TAP_SLOP = 6;
const TAP_TIME = 450;

interface Handle {
  objects: readonly Object3D[];
  handlers: DragHandlers;
}

interface Tap {
  objects: readonly Object3D[];
  onTap: (hit: Intersection) => void;
}

type Gesture =
  | { kind: "drag"; handle: Handle; id: number }
  | { kind: "orbit"; id: number; x: number; y: number; startX: number; startY: number; at: number };

function list(objects: Object3D | readonly Object3D[]): readonly Object3D[] {
  return Array.isArray(objects) ? objects : [objects as Object3D];
}

function remove<T>(items: T[], item: T): void {
  const i = items.indexOf(item);
  if (i >= 0) items.splice(i, 1);
}

export interface Pointer extends BenchPointer {
  dispose(): void;
}

export function createPointer(
  canvas: HTMLCanvasElement,
  camera: PerspectiveCamera,
  orbit: Orbit,
  wake: () => void,
  orbitKeys: boolean,
): Pointer {
  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const handles: Handle[] = [];
  const taps: Tap[] = [];
  const listeners = new AbortController();
  const { signal } = listeners;
  let over = false;
  let client: { x: number; y: number } | null = null;
  let gesture: Gesture | null = null;
  let hovered: Handle | null = null;

  function aim(x: number, y: number): Raycaster {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    camera.updateMatrixWorld();
    raycaster.setFromCamera(ndc, camera);
    return raycaster;
  }

  function hitAt(x: number, y: number, objects: readonly Object3D[]): Intersection | null {
    return aim(x, y).intersectObjects(objects as Object3D[], true)[0] ?? null;
  }

  function handleAt(x: number, y: number): { handle: Handle; hit: Intersection } | null {
    let best: { handle: Handle; hit: Intersection } | null = null;
    for (const handle of handles) {
      const hit = hitAt(x, y, handle.objects);
      if (hit && (!best || hit.distance < best.hit.distance)) best = { handle, hit };
    }
    return best;
  }

  function setHover(next: Handle | null): void {
    if (next === hovered) return;
    hovered?.handlers.hover?.(false);
    hovered = next;
    hovered?.handlers.hover?.(true);
    wake();
  }

  function setCursor(): void {
    if (gesture?.kind === "drag") canvas.style.cursor = "grabbing";
    else if (gesture?.kind === "orbit") canvas.style.cursor = "grabbing";
    else if (hovered) canvas.style.cursor = "move";
    else canvas.style.cursor = orbit.enabled ? "grab" : "";
  }

  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.isPrimary || e.button !== 0 || gesture) return;
      const found = handleAt(e.clientX, e.clientY);
      if (found) {
        gesture = { kind: "drag", handle: found.handle, id: e.pointerId };
        found.handle.handlers.start?.(found.hit);
        e.preventDefault();
      } else if (orbit.enabled || taps.length > 0) {
        gesture = { kind: "orbit", id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, at: e.timeStamp };
      } else return;
      canvas.setPointerCapture(e.pointerId);
      setCursor();
      wake();
    },
    { signal },
  );

  canvas.addEventListener(
    "touchstart",
    (e) => {
      if (gesture?.kind === "drag") e.preventDefault();
    },
    { signal, passive: false },
  );

  canvas.addEventListener(
    "pointermove",
    (e) => {
      client = { x: e.clientX, y: e.clientY };
      over = true;
      if (gesture && e.pointerId === gesture.id) {
        if (gesture.kind === "drag") gesture.handle.handlers.move(aim(e.clientX, e.clientY).ray);
        else if (orbit.enabled) {
          const scale = ORBIT_DEGREES_PER_HEIGHT / Math.max(canvas.clientHeight, 1);
          orbit.nudge(-(e.clientX - gesture.x) * scale, (e.clientY - gesture.y) * scale);
          gesture.x = e.clientX;
          gesture.y = e.clientY;
        }
        wake();
        return;
      }
      if (e.pointerType === "mouse") setHover(handleAt(e.clientX, e.clientY)?.handle ?? null);
      setCursor();
    },
    { signal },
  );

  function tapAt(x: number, y: number): void {
    let best: { tap: Tap; hit: Intersection } | null = null;
    for (const tap of taps) {
      const hit = hitAt(x, y, tap.objects);
      if (hit && (!best || hit.distance < best.hit.distance)) best = { tap, hit };
    }
    best?.tap.onTap(best.hit);
  }

  function release(e: PointerEvent): void {
    if (!gesture || e.pointerId !== gesture.id) return;
    if (gesture.kind === "drag") gesture.handle.handlers.end?.();
    const still =
      gesture.kind === "orbit" &&
      e.type === "pointerup" &&
      Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY) < TAP_SLOP &&
      e.timeStamp - gesture.at < TAP_TIME;
    gesture = null;
    if (still) tapAt(e.clientX, e.clientY);
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    setHover(e.pointerType === "mouse" ? (handleAt(e.clientX, e.clientY)?.handle ?? null) : null);
    setCursor();
    wake();
  }
  canvas.addEventListener("pointerup", release, { signal });
  canvas.addEventListener("pointercancel", release, { signal });
  canvas.addEventListener(
    "pointerleave",
    () => {
      over = false;
      client = null;
      if (!gesture) setHover(null);
    },
    { signal },
  );

  canvas.addEventListener(
    "keydown",
    (e) => {
      if (!orbit.enabled || !orbitKeys) return;
      const step: Record<string, [number, number]> = {
        ArrowLeft: [-KEY_STEP, 0],
        ArrowRight: [KEY_STEP, 0],
        ArrowUp: [0, KEY_STEP],
        ArrowDown: [0, -KEY_STEP],
      };
      const move = step[e.key];
      if (!move) return;
      e.preventDefault();
      orbit.nudge(move[0], move[1]);
      wake();
    },
    { signal },
  );

  setCursor();

  return {
    get over() {
      return over;
    },
    get dragging() {
      return gesture?.kind === "drag";
    },
    ray() {
      return client ? aim(client.x, client.y).ray : null;
    },
    pick(objects) {
      return client ? hitAt(client.x, client.y, objects) : null;
    },
    draggable(objects, handlers) {
      const handle: Handle = { objects: list(objects), handlers };
      handles.push(handle);
      setCursor();
      return () => {
        remove(handles, handle);
        if (hovered === handle) setHover(null);
      };
    },
    tappable(objects, onTap) {
      const tap: Tap = { objects: list(objects), onTap };
      taps.push(tap);
      return () => remove(taps, tap);
    },
    dispose() {
      listeners.abort();
    },
  };
}
