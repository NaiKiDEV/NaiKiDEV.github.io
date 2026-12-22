import { Box3, Vector3 } from "three";
import { exhibits, OPENING_PART } from "../../scenes/home/exhibits";
import { SCENES } from "../../scenes";
import { announceArrival, forgetArrival } from "../arrival";
import type { Director } from "../director";
import type { PieceHandle } from "../pieces";
import type { SceneSpec } from "../types";

const PUSH_SECONDS = 0.65;
const PUSH_FILL = 0.8;
const LOAD_PATIENCE = 500;
const STUCK_AFTER = 6000;
const NEAREST = 0.4;

export interface Entry {
  warm(id: string, href: string): void;
  open(id: string, href: string): void;
  update(): void;
  active(): string | null;
}

interface EntryOptions {
  director: Director;
  pieces: ReadonlyMap<string, PieceHandle>;
  reducedMotion: boolean;
  signal: AbortSignal;
  onLeave(): void;
  onReturn(): void;
}

export function createEntry({ director, pieces, reducedMotion, signal, onLeave, onReturn }: EntryOptions): Entry {
  const { controls } = director;
  const warmed = new Map<string, Promise<SceneSpec | null>>();
  const box = new Box3();
  let leaving: { id: string; href: string; pushing: boolean } | null = null;
  let limits: { near: number; min: number; max: number } | null = null;
  let returning = false;

  function warm(id: string, href: string): Promise<SceneSpec | null> {
    const known = warmed.get(id);
    if (known) return known;
    const loading = Promise.all([SCENES[id]?.() ?? null, import("../runtime")]).then(
      ([spec]) => spec,
      () => null,
    );
    warmed.set(id, loading);
    const link = document.createElement("link");
    link.rel = "prefetch";
    link.href = href;
    document.head.append(link);
    return loading;
  }

  function partBox(id: string): Box3 | null {
    const piece = pieces.get(id);
    if (!piece || !exhibits[id]) return null;
    piece.bounds(box, piece.group.getObjectByName(OPENING_PART));
    return box.isEmpty() ? null : box;
  }

  function announce(): void {
    if (!leaving || leaving.pushing) return;
    const piece = exhibits[leaving.id]?.opens;
    const part = partBox(leaving.id);
    if (piece && part) announceArrival({ slug: leaving.id, piece, spot: director.measure(part) });
  }

  function go(href: string): void {
    const departure = leaving;
    window.location.assign(href);
    if (!departure) return;
    setTimeout(() => {
      if (!signal.aborted && leaving === departure && document.visibilityState === "visible") comeBack();
    }, STUCK_AFTER);
  }

  function push(id: string, spec: SceneSpec): boolean {
    const part = partBox(id);
    if (!part) return false;
    limits ??= { near: controls.minDistance, min: controls.minAzimuthAngle, max: controls.maxAzimuthAngle };
    controls.minDistance = NEAREST;
    controls.minAzimuthAngle = -Infinity;
    controls.maxAzimuthAngle = Infinity;
    const direction = new Vector3(...spec.overview.target).sub(new Vector3(...spec.overview.position)).normalize();
    director.frame(part, direction, PUSH_FILL, true, PUSH_SECONDS);
    return true;
  }

  async function open(id: string, href: string): Promise<void> {
    if (leaving) return;
    if (reducedMotion || !SCENES[id] || !exhibits[id]) {
      go(href);
      return;
    }
    leaving = { id, href, pushing: true };
    controls.enabled = false;
    const patience = new Promise<null>((resolve) => setTimeout(resolve, LOAD_PATIENCE, null));
    const spec = await Promise.race([warm(id, href), patience]);
    if (signal.aborted) return;
    if (!spec || !push(id, spec)) {
      go(href);
      return;
    }
    onLeave();
  }

  function comeBack(): void {
    if (!leaving) return;
    leaving = null;
    returning = true;
    forgetArrival();
    onReturn();
  }

  function update(): void {
    if (returning && !director.gliding()) {
      returning = false;
      controls.enabled = true;
      if (limits) {
        controls.minDistance = limits.near;
        controls.minAzimuthAngle = limits.min;
        controls.maxAzimuthAngle = limits.max;
        limits = null;
      }
    }
    if (!leaving?.pushing || !limits || director.gliding()) return;
    leaving.pushing = false;
    announce();
    go(leaving.href);
  }

  window.addEventListener("pageswap", announce, { signal });
  window.addEventListener(
    "pageshow",
    (e) => {
      if (e.persisted) comeBack();
    },
    { signal },
  );

  return {
    warm: (id, href) => void warm(id, href),
    open: (id, href) => void open(id, href),
    update,
    active: () => leaving?.id ?? null,
  };
}
