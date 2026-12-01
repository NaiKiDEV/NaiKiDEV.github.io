import { Mesh, MeshBasicMaterial, Sphere, SphereGeometry, Vector3, type Ray } from "three";
import { ACCENT, INK, surfaceMaterial } from "../../scene/materials";
import { createDots, createStroke, type BenchContext, type BenchScene, type BenchSpec, type DotStyle, type Stroke } from "../kit/bench";
import { PLACES } from "./places";
import { CHECKED, EXTRA, MISSED, OUTSIDE, RETURNED, type SearchRun } from "./run";
import { EARTH_RADIUS_KM, type Box, type LatLon } from "./search";
import type { Mistake } from "./state";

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

type Part = "cap" | "lat" | "lon" | "wrap" | "pole" | "origin";

const RAD = Math.PI / 180;
const LINE_R = 1.004;
const DOT_R = 1.007;
const PIN_R = 1.012;
const CAP_LIFT = 0.32;
const FRAME_MARGIN = 1.3;
const GLOW_RATE = 9;
const HOT = new Vector3(1, 0.98, 0.94);
const KEY_DEGREES = 1;
const SHIFT_DEGREES = 10;
const MAX_LAT = 89;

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

const STYLES: Record<number, DotStyle> = {
  [OUTSIDE]: { color: INK, size: 2, alpha: 0.5 },
  [CHECKED]: { color: INK, size: 2.5, alpha: 0.85 },
  [RETURNED]: { color: HOT, size: 3.2, alpha: 1 },
  [MISSED]: { color: ACCENT, size: 7.5, alpha: 1, ring: true },
  [EXTRA]: { color: ACCENT, size: 5, alpha: 1 },
};
const HIDDEN: DotStyle = { color: INK, size: 0, alpha: 0 };

export function toVector(lat: number, lon: number, r = 1, out = new Vector3()): Vector3 {
  const phi = lat * RAD;
  const lambda = lon * RAD;
  return out.set(Math.cos(phi) * Math.sin(lambda) * r, Math.sin(phi) * r, Math.cos(phi) * Math.cos(lambda) * r);
}

const round = (value: number): number => Math.round(value * 100) / 100;

function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

function toLatLon(v: Vector3): LatLon {
  const n = v.clone().normalize();
  return { lat: Math.asin(n.y) / RAD, lon: Math.atan2(n.x, n.z) / RAD };
}

function parallel(lat: number, west: number, east: number): Vector3[] {
  const steps = Math.max(8, Math.ceil(Math.abs(east - west) / 2));
  return Array.from({ length: steps + 1 }, (_, i) => toVector(lat, west + ((east - west) * i) / steps, LINE_R));
}

function meridian(lon: number, south: number, north: number): Vector3[] {
  const steps = Math.max(8, Math.ceil(Math.abs(north - south) / 2));
  return Array.from({ length: steps + 1 }, (_, i) => toVector(south + ((north - south) * i) / steps, lon, LINE_R));
}

function capRing(origin: LatLon, radiusKm: number): Vector3[] {
  const r = Math.min(radiusKm / EARTH_RADIUS_KM, Math.PI);
  const u = toVector(origin.lat, origin.lon);
  const east = new Vector3(0, 1, 0).cross(u);
  if (east.lengthSq() < 1e-8) east.set(1, 0, 0);
  east.normalize();
  const north = u.clone().cross(east).normalize();
  return Array.from({ length: 193 }, (_, i) => {
    const t = (i / 192) * Math.PI * 2;
    return u
      .clone()
      .multiplyScalar(Math.cos(r))
      .addScaledVector(east, Math.cos(t) * Math.sin(r))
      .addScaledVector(north, Math.sin(t) * Math.sin(r))
      .multiplyScalar(LINE_R);
  });
}

function boxRuns(box: Box, origin: LatLon, wraps: boolean): { lat: Vector3[][]; lon: Vector3[][] } {
  if (!Number.isFinite(box.dLon)) return { lat: [], lon: [] };
  const full = box.dLon >= 180;
  let west = full ? origin.lon - 180 : origin.lon - box.dLon;
  let east = full ? origin.lon + 180 : origin.lon + box.dLon;
  if (!wraps) {
    west = Math.max(west, -180);
    east = Math.min(east, 180);
  }
  const south = Math.max(box.minLat, -90);
  const north = Math.min(box.maxLat, 90);
  const lat = [south, north].filter((l) => Math.abs(l) < 89.9).map((l) => parallel(l, west, east));
  const lon = full && wraps ? [] : [meridian(west, south, north), meridian(east, south, north)];
  return { lat, lon };
}

function graticule(): Vector3[][] {
  const runs: Vector3[][] = [];
  for (let lon = -150; lon <= 150; lon += 30) runs.push(meridian(lon, -90, 90));
  for (let lat = -60; lat <= 60; lat += 30) runs.push(parallel(lat, -180, 180));
  return runs;
}

function globeSurface(origin: { value: Vector3 }, cosR: { value: number }): Mesh {
  const material = surfaceMaterial(0.22);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOrigin = origin;
    shader.uniforms.uCos = cosR;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSphere;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSphere = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uOrigin;\nuniform float uCos;\nvarying vec3 vSphere;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>\nfloat cap = smoothstep(uCos - 0.0015, uCos + 0.0015, dot(normalize(vSphere), uOrigin));\ndiffuseColor.rgb *= 1.0 + cap * ${CAP_LIFT.toFixed(2)};`,
      );
  };
  return new Mesh(new SphereGeometry(1, 96, 64), material);
}

interface PartLook {
  strokes: { stroke: Stroke; opacity: number }[];
  glow: number;
  goal: number;
}

function build(ctx: BenchContext): BenchScene<GlobeProps> {
  const { scene, pointer, orbit } = ctx;
  const originUniform = { value: new Vector3(0, 0, 1) };
  const cosUniform = { value: 1 };
  const globe = globeSurface(originUniform, cosUniform);
  scene.add(globe);

  const parts = new Map<Part, PartLook>();
  function stroke(part: Part | null, opacity: number, dash = 0, hidden = false): Stroke {
    const s = createStroke({ opacity, dash, hidden });
    scene.add(s.object);
    if (part) {
      const look = parts.get(part) ?? { strokes: [], glow: 0, goal: 0 };
      look.strokes.push({ stroke: s, opacity });
      parts.set(part, look);
    }
    return s;
  }

  stroke(null, 0.13).set(graticule());
  stroke("wrap", 0.32, 0.03).set(meridian(180, -90, 90));
  stroke("pole", 0.6).set([
    [new Vector3(0, 1, 0), new Vector3(0, 1.16, 0)],
    [new Vector3(0, -1, 0), new Vector3(0, -1.16, 0)],
  ]);
  const cap = stroke("cap", 0.95);
  const capBack = stroke("cap", 0.14, 0.025, true);
  const latEdges = stroke("lat", 0.8, 0.028);
  const latBack = stroke("lat", 0.1, 0.028, true);
  const lonEdges = stroke("lon", 0.8, 0.028);
  const lonBack = stroke("lon", 0.1, 0.028, true);

  const dots = createDots(PLACES.length, { onSphere: true });
  const marks = createDots(PLACES.length, { onSphere: true });
  marks.object.renderOrder = 7;
  const at = new Vector3();
  PLACES.forEach((p, i) => {
    dots.place(i, toVector(p.lat, p.lon, DOT_R, at));
    marks.place(i, at);
    marks.style(i, HIDDEN);
  });
  dots.commit();
  marks.commit();
  scene.add(dots.object, marks.object);

  const pin = createDots(2, { onSphere: true });
  pin.object.renderOrder = 8;
  scene.add(pin.object);
  parts.set("origin", { strokes: [], glow: 0, goal: 0 });
  const grip = new MeshBasicMaterial();
  grip.visible = false;
  const handle = new Mesh(new SphereGeometry(0.075, 12, 8), grip);
  scene.add(handle);

  const unit = new Sphere(new Vector3(), 1);
  let marked = 0;
  let props: GlobeProps | null = null;
  let jump = -1;
  let hover = 0;
  let hoverGoal = 0;
  let pulled = false;

  function originFrom(ray: Ray): LatLon {
    const hit = ray.intersectSphere(unit, new Vector3());
    if (hit) return toLatLon(hit);
    const nearest = ray.closestPointToPoint(new Vector3(), new Vector3());
    return toLatLon(nearest.lengthSq() > 1e-8 ? nearest : ray.direction.clone().negate());
  }

  function moveOrigin(ray: Ray): void {
    const next = originFrom(ray);
    props?.onOrigin({ lat: round(next.lat), lon: round(next.lon) });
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
    move: moveOrigin,
    end() {
      pulled = false;
      hoverGoal = 0;
    },
    hover(over) {
      hoverGoal = over || pulled ? 1 : 0;
    },
  });
  pointer.tappable(globe, (hit) => {
    const next = toLatLon(hit.point);
    props?.onOrigin({ lat: round(next.lat), lon: round(next.lon) });
  });

  function placePin(origin: LatLon): void {
    const top = toVector(origin.lat, origin.lon, PIN_R);
    pin.place(0, top);
    pin.place(1, top);
    pin.commit();
    handle.position.copy(top);
    originUniform.value.copy(top).normalize();
  }

  function paint(run: SearchRun): void {
    let k = 0;
    for (let i = 0; i < PLACES.length; i++) {
      const state = run.states[i];
      const wrong = state === MISSED || state === EXTRA;
      dots.style(i, wrong ? HIDDEN : STYLES[state]);
      if (wrong) {
        marks.place(k, toVector(PLACES[i].lat, PLACES[i].lon, DOT_R, at));
        marks.style(k++, STYLES[state]);
      }
    }
    for (let i = k; i < marked; i++) marks.style(i, HIDDEN);
    marked = k;
    dots.commit();
    marks.commit();
  }

  function setGoals(p: GlobeProps): void {
    const wrong = p.mistake ? WRONG_PART[p.mistake] : null;
    const focused = p.focus ? (FOCUS_PARTS[p.focus] ?? []) : [];
    for (const [part, look] of parts) look.goal = part === wrong || focused.includes(part) ? 1 : 0;
  }

  function sync(next: GlobeProps): void {
    const prev = props;
    props = next;
    if (!prev || prev.origin !== next.origin || prev.radiusKm !== next.radiusKm || prev.run !== next.run) {
      const ring = capRing(next.origin, next.radiusKm);
      cap.set(ring);
      capBack.set(ring);
      cosUniform.value = Math.cos(Math.min(next.radiusKm / EARTH_RADIUS_KM, Math.PI));
      const runs = boxRuns(next.run.box, next.origin, next.run.wraps);
      latEdges.set(runs.lat);
      latBack.set(runs.lat);
      lonEdges.set(runs.lon);
      lonBack.set(runs.lon);
      placePin(next.origin);
      paint(next.run);
    }
    if (next.jump !== jump || next.radiusKm !== prev?.radiusKm) {
      const r = Math.min(next.radiusKm / EARTH_RADIUS_KM, Math.PI / 2);
      orbit.zoomTo({ radius: Math.sin(r) * FRAME_MARGIN, offset: Math.cos(r) }, { instant: jump === -1 });
    }
    if (next.jump !== jump) {
      orbit.turnTo(next.view.lon, next.view.lat, { instant: jump === -1 });
      jump = next.jump;
    }
    const scale = next.compact ? 0.85 : 1;
    dots.setScale(scale);
    marks.setScale(scale);
    pin.setScale(scale);
    setGoals(next);
  }

  function frame(dt: number): boolean {
    const k = ctx.reducedMotion ? 1 : 1 - Math.exp(-dt * GLOW_RATE);
    let moving = false;
    for (const look of parts.values()) {
      look.glow += (look.goal - look.glow) * k;
      if (Math.abs(look.goal - look.glow) > 0.002) moving = true;
      else look.glow = look.goal;
      for (const { stroke: s, opacity } of look.strokes) {
        s.material.uniforms.uColor.value.copy(INK).lerp(ACCENT, look.glow);
        s.material.uniforms.uOpacity.value = opacity + (Math.min(1, opacity * 1.4 + 0.25) - opacity) * look.glow;
      }
    }
    const origin = parts.get("origin");
    hover += (hoverGoal - hover) * k;
    if (Math.abs(hoverGoal - hover) > 0.002) moving = true;
    else hover = hoverGoal;
    const lift = Math.max(hover, origin?.glow ?? 0);
    pin.style(0, { color: ACCENT, size: 12 + lift * 10, alpha: 0.35 + lift * 0.65, ring: true });
    pin.style(1, { color: ACCENT, size: 8 + lift * 2 });
    pin.commit();
    return moving;
  }

  function resize(): void {
    dots.setDpr(ctx.size.dpr);
    marks.setDpr(ctx.size.dpr);
    pin.setDpr(ctx.size.dpr);
  }
  resize();

  function dispose(): void {
    ctx.canvas.removeEventListener("keydown", onKey);
  }

  return { sync, frame, resize, dispose };
}

export const globeSpec: BenchSpec<GlobeProps> = {
  view: { radius: 1.04, fov: 28, padding: 0.04, minPitch: -80, maxPitch: 80 },
  keys: "Arrow keys move the origin. Hold Shift for bigger steps. Drag to turn the globe.",
  build,
};
