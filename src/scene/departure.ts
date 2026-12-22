import type { Box3, Vector3 } from "three";
import { forgetArrival } from "./arrival";
import type { Director } from "./director";

const PUSH_SECONDS = 0.65;
const PUSH_FILL = 0.8;
const PUSH_DEADLINE = 1500;
const STUCK_AFTER = 6000;
const NEAREST = 0.4;

interface Trip {
  navigate(): void;
  announce?: () => void;
  pushing: boolean;
  gone: boolean;
}

export interface Departure {
  begin(navigate: () => void): boolean;
  push(box: Box3, direction: Vector3, announce: () => void): void;
  leave(): void;
  hold(): void;
  cancel(): void;
  comeBack(): void;
  update(): void;
  active(): boolean;
  returning(): boolean;
}

interface DepartureOptions {
  director: Director;
  signal: AbortSignal;
  onRestore?: () => void;
  onReturn(): void;
  onSettled?: () => void;
}

export function createDeparture({ director, signal, onRestore, onReturn, onSettled }: DepartureOptions): Departure {
  const { controls } = director;
  let trip: Trip | null = null;
  let limits: { near: number; min: number; max: number } | null = null;
  let returning = false;

  function begin(navigate: () => void): boolean {
    if (trip) return false;
    trip = { navigate, pushing: false, gone: false };
    returning = false;
    limits ??= { near: controls.minDistance, min: controls.minAzimuthAngle, max: controls.maxAzimuthAngle };
    controls.enabled = false;
    controls.minDistance = NEAREST;
    controls.minAzimuthAngle = -Infinity;
    controls.maxAzimuthAngle = Infinity;
    return true;
  }

  function depart(from: Trip): void {
    if (signal.aborted || trip !== from || from.gone) return;
    from.gone = true;
    from.announce?.();
    from.navigate();
    setTimeout(() => {
      if (!signal.aborted && trip === from && document.visibilityState === "visible") comeBack();
    }, STUCK_AFTER);
  }

  function push(box: Box3, direction: Vector3, announce: () => void): void {
    if (!trip || trip.gone) return;
    const pushed = trip;
    pushed.pushing = true;
    pushed.announce = announce;
    director.frame(box, direction, PUSH_FILL, true, PUSH_SECONDS);
    setTimeout(() => depart(pushed), PUSH_DEADLINE);
  }

  function comeBack(): void {
    if (!trip) return;
    trip = null;
    returning = true;
    forgetArrival();
    onReturn();
  }

  function release(): void {
    returning = false;
    controls.enabled = true;
    if (limits) {
      controls.minDistance = limits.near;
      controls.minAzimuthAngle = limits.min;
      controls.maxAzimuthAngle = limits.max;
      limits = null;
    }
    onSettled?.();
  }

  window.addEventListener(
    "pageswap",
    () => {
      if (trip?.gone) trip.announce?.();
    },
    { signal },
  );
  window.addEventListener(
    "pageshow",
    (e) => {
      if (!e.persisted) return;
      onRestore?.();
      comeBack();
    },
    { signal },
  );

  return {
    begin,
    push,
    leave: () => {
      if (trip) depart(trip);
    },
    hold: () => void begin(() => {}),
    cancel: () => {
      if (trip && !trip.gone) comeBack();
    },
    comeBack,
    update() {
      if (director.gliding()) return;
      if (returning) release();
      if (trip?.pushing) depart(trip);
    },
    active: () => trip !== null,
    returning: () => returning,
  };
}
