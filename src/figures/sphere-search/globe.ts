import { Mesh, MeshBasicMaterial, Sphere, SphereGeometry, Vector3, type Ray } from "three";
import { ACCENT, INK } from "../../scene/materials";
import { createDots, type BenchContext, type BenchScene, type BenchSpec } from "../kit/bench";
import { angular, drawCells, drawLatEdges, drawLonEdges, drawMeridian, drawParallel, drawRing, spanOf, toLatLon, toVector } from "./geometry.ts";
import { WRONG, createMarks } from "./marks.ts";
import { PLACES } from "./places.ts";
import { runSearch, type SearchRun } from "./run.ts";
import { boundingBox, type LatLon } from "./search.ts";
import type { Mistake } from "./state.ts";
import { createSurface } from "./surface.ts";
import { createTrace, type Trace } from "./trace.ts";

export interface GlobeProps {
  origin: LatLon;
  radiusKm: number;
  view: LatLon;
  jump: number;
  run: SearchRun;
  mistake: Mistake | null;
  focus: string | null;
  compact: boolean;
  onOrigin(origin: LatLon): void;
}

type Part = "cap" | "lat" | "lon" | "wrap" | "pole" | "origin" | "right" | "cells";

const PIN_R = 1.012;
const FRAME_MARGIN = 1.3;
const GLOW_RATE = 9;
const GROW_RATE = 6;
const GROW_FLOOR = 900;
const SEEN = 0.35;
const KEY_DEGREES = 1;
const SHIFT_DEGREES = 10;
const MAX_LAT = 89;
const ARC = 400;

const KEY_MOVES: Record<string, readonly [lat: number, lon: number]> = {
  ArrowUp: [1, 0],
  ArrowDown: [-1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

const WRONG_PART: Record<Mistake, Part | null> = {
  "narrow-box": "lon",
  "no-wrap": "wrap",
  pole: "pole",
  "first-n": null,
};

const FOCUS_PARTS: Record<string, readonly Part[]> = {
  box: ["lat", "lon"],
  lat: ["lat"],
  lon: ["lon"],
  wrap: ["wrap"],
  pole: ["pole"],
  cap: ["cap"],
  haversine: ["cap"],
  origin: ["origin"],
};

const round = (value: number): number => Math.round(value * 100) / 100;

const wrapLon = (lon: number): number => ((((lon + 180) % 360) + 360) % 360) - 180;

interface PartLook {
  readonly traces: { readonly trace: Trace; readonly opacity: number }[];
  glow: number;
  goal: number;
  wrong: number;
  wrongGoal: number;
  shown: number;
  shownGoal: number;
}

const emptyLook = (shown: number): PartLook => ({ traces: [], glow: 0, goal: 0, wrong: 0, wrongGoal: 0, shown, shownGoal: shown });

function build(ctx: BenchContext): BenchScene<GlobeProps> {
  const { scene, pointer, orbit } = ctx;
  const surface = createSurface();
  scene.add(surface.mesh);

  const parts = new Map<Part, PartLook>();
  function trace(part: Part | null, segments: number, opacity: number, dash = 0, hidden = false): Trace {
    const made = createTrace(segments, { opacity, dash, hidden });
    scene.add(made.object);
    if (!part) return made;
    const look = parts.get(part) ?? emptyLook(part === "right" || part === "cells" ? 0 : 1);
    look.traces.push({ trace: made, opacity });
    parts.set(part, look);
    return made;
  }

  trace(null, 1900, 0.13).draw((pen) => {
    for (let lon = -150; lon <= 150; lon += 30) drawMeridian(pen, lon, -90, 90);
    for (let lat = -60; lat <= 60; lat += 30) drawParallel(pen, lat, -180, 180);
  });
  trace("wrap", 100, 0.32, 0.03).draw((pen) => drawMeridian(pen, 180, -90, 90));
  trace("pole", 2, 0.6).draw((pen) => {
    for (const end of [1, -1]) {
      pen.move(new Vector3(0, end, 0));
      pen.line(new Vector3(0, end * 1.16, 0));
    }
  });
  const caps = [trace("cap", ARC, 0.95), trace("cap", ARC, 0.14, 0.025, true)];
  const lats = [trace("lat", ARC, 0.85, 0.028), trace("lat", ARC, 0.1, 0.028, true)];
  const lons = [trace("lon", ARC, 0.85, 0.028), trace("lon", ARC, 0.1, 0.028, true)];
  const right = trace("right", ARC * 2, 0.6, 0.012);
  const cells = trace("cells", ARC, 0.4);

  const marks = createMarks(PLACES);
  scene.add(...marks.objects);
  const pin = createDots(2, { onSphere: true });
  pin.object.renderOrder = 8;
  scene.add(pin.object);
  parts.set("origin", emptyLook(1));
  const grip = new MeshBasicMaterial();
  grip.visible = false;
  const handle = new Mesh(new SphereGeometry(0.075, 12, 8), grip);
  scene.add(handle);

  const unit = new Sphere(new Vector3(), 1);
  const up = new Vector3(0, 0, 1);
  let props: GlobeProps | null = null;
  let jump = -1;
  let shown = 0;
  let dirty = false;
  let seen = false;
  let hover = 0;
  let hoverGoal = 0;
  let pulled = false;

  const watcher = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      seen = true;
      watcher.disconnect();
      ctx.invalidate();
    },
    { threshold: SEEN },
  );
  watcher.observe(ctx.canvas);

  function originFrom(ray: Ray): LatLon {
    const hit = ray.intersectSphere(unit, new Vector3());
    if (hit) return toLatLon(hit);
    const nearest = ray.closestPointToPoint(new Vector3(), new Vector3());
    return toLatLon(nearest.lengthSq() > 1e-8 ? nearest : ray.direction.clone().negate());
  }

  function choose({ lat, lon }: LatLon): void {
    props?.onOrigin({ lat: round(lat), lon: round(lon) });
  }

  function onKey(event: KeyboardEvent): void {
    const move = KEY_MOVES[event.key];
    if (!move || !props || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const step = event.shiftKey ? SHIFT_DEGREES : KEY_DEGREES;
    const lat = round(Math.min(MAX_LAT, Math.max(-MAX_LAT, props.origin.lat + move[0] * step)));
    const lon = round(wrapLon(props.origin.lon + move[1] * step));
    props.onOrigin({ lat, lon });
    orbit.turnTo(lon, lat);
    ctx.invalidate();
  }
  ctx.canvas.addEventListener("keydown", onKey);

  pointer.draggable(handle, {
    start() {
      pulled = true;
      hoverGoal = 1;
    },
    move: (ray) => choose(originFrom(ray)),
    end() {
      pulled = false;
      hoverGoal = 0;
    },
    hover(over) {
      hoverGoal = over || pulled ? 1 : 0;
    },
  });
  pointer.tappable(surface.mesh, (hit) => choose(toLatLon(hit.point)));

  function placePin(origin: LatLon): void {
    toVector(origin.lat, origin.lon, PIN_R, up);
    pin.place(0, up);
    pin.place(1, up);
    pin.commit();
    handle.position.copy(up);
    up.normalize();
  }

  function redraw({ origin, radiusKm, mistake, run: settled }: GlobeProps): void {
    const run = shown === radiusKm ? settled : runSearch(PLACES, origin, shown, mistake);
    const span = spanOf(run.box, origin, run.wraps);
    const r = angular(shown);
    for (const cap of caps) cap.draw((pen) => drawRing(pen, origin, r));
    for (const lat of lats) lat.draw((pen) => drawLatEdges(pen, span));
    for (const lon of lons) lon.draw((pen) => drawLonEdges(pen, span));
    if (mistake && WRONG_PART[mistake]) {
      const whole = spanOf(boundingBox(origin, shown), origin, true);
      right.draw((pen) => {
        drawLatEdges(pen, whole);
        drawLonEdges(pen, whole);
      });
    }
    if (mistake === "first-n") cells.draw((pen) => drawCells(pen, origin, r));
    surface.show(origin, up, shown, run.box, run.wraps);
    marks.show(run.states);
  }

  function setGoals({ mistake, focus }: GlobeProps): void {
    const wrong = mistake ? WRONG_PART[mistake] : null;
    const focused = focus ? (FOCUS_PARTS[focus] ?? []) : [];
    for (const [part, look] of parts) {
      look.goal = focused.includes(part) ? 1 : 0;
      look.wrongGoal = part === wrong ? 1 : 0;
    }
    const show = (part: Part, on: boolean) => {
      const look = parts.get(part);
      if (look) look.shownGoal = on ? 1 : 0;
    };
    show("right", wrong !== null);
    show("cells", mistake === "first-n");
  }

  function sync(next: GlobeProps): void {
    const prev = props;
    props = next;
    const moved = !prev || prev.origin !== next.origin;
    if (moved) placePin(next.origin);
    if (next.jump !== jump) shown = 0;
    if (ctx.reducedMotion || (seen && Math.abs(next.radiusKm - shown) < 1)) shown = next.radiusKm;
    if (moved || prev.radiusKm !== next.radiusKm || prev.run !== next.run) dirty = true;
    if (next.jump !== jump || next.radiusKm !== prev?.radiusKm) {
      const r = Math.min(angular(next.radiusKm), Math.PI / 2);
      orbit.zoomTo({ radius: Math.sin(r) * FRAME_MARGIN, offset: Math.cos(r) }, { instant: jump === -1 });
    }
    if (next.jump !== jump) {
      orbit.turnTo(next.view.lon, next.view.lat, { instant: jump === -1 });
      jump = next.jump;
    }
    const scale = next.compact ? 0.9 : 1;
    marks.setScale(scale);
    pin.setScale(scale);
    setGoals(next);
  }

  function grow(dt: number, goal: number): boolean {
    if (!seen || shown === goal) return false;
    const gap = goal - shown;
    const step = Math.max(Math.abs(gap) * (1 - Math.exp(-dt * GROW_RATE)), dt * GROW_FLOOR);
    shown = Math.abs(gap) <= step ? goal : shown + Math.sign(gap) * step;
    dirty = true;
    return shown !== goal;
  }

  function ease(look: PartLook, k: number): boolean {
    look.glow += (look.goal - look.glow) * k;
    look.wrong += (look.wrongGoal - look.wrong) * k;
    look.shown += (look.shownGoal - look.shown) * k;
    if (Math.max(Math.abs(look.goal - look.glow), Math.abs(look.wrongGoal - look.wrong), Math.abs(look.shownGoal - look.shown)) > 0.002) return true;
    look.glow = look.goal;
    look.wrong = look.wrongGoal;
    look.shown = look.shownGoal;
    return false;
  }

  function frame(dt: number): boolean {
    const k = ctx.reducedMotion ? 1 : 1 - Math.exp(-dt * GLOW_RATE);
    let moving = props ? grow(dt, props.radiusKm) : false;
    if (dirty && props) {
      redraw(props);
      dirty = false;
    }
    for (const look of parts.values()) {
      if (ease(look, k)) moving = true;
      const lift = Math.max(look.glow, look.wrong);
      for (const { trace: made, opacity } of look.traces) {
        const { uColor, uOpacity } = made.material.uniforms;
        uColor.value.copy(INK).lerp(WRONG, look.wrong).lerp(ACCENT, look.glow);
        uOpacity.value = (opacity + (Math.min(1, opacity * 1.4 + 0.4) - opacity) * lift) * look.shown;
        made.object.visible = look.shown > 0;
      }
    }
    hover += (hoverGoal - hover) * k;
    if (Math.abs(hoverGoal - hover) > 0.002) moving = true;
    else hover = hoverGoal;
    const lift = Math.max(hover, parts.get("origin")?.glow ?? 0);
    pin.style(0, { color: ACCENT, size: 12 + lift * 10, alpha: 0.35 + lift * 0.65, ring: true });
    pin.style(1, { color: ACCENT, size: 8 + lift * 2 });
    pin.commit();
    return moving;
  }

  function resize(): void {
    marks.setDpr(ctx.size.dpr);
    pin.setDpr(ctx.size.dpr);
  }
  resize();

  function dispose(): void {
    watcher.disconnect();
    ctx.canvas.removeEventListener("keydown", onKey);
  }

  return { sync, frame, resize, dispose };
}

export const globeSpec: BenchSpec<GlobeProps> = {
  view: { radius: 1.04, fov: 28, padding: 0.04, minPitch: -80, maxPitch: 80 },
  keys: "Arrow keys move the origin, Shift for bigger steps.",
  build,
};
