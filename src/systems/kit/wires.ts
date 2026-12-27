import { BufferAttribute, BufferGeometry, Line, Vector3, type Group } from "three";
import { INK, lineMaterial, type LineMaterial } from "../../scene/materials";
import { clamp01, easeInOut, mix } from "./ease";
import { wireKey } from "./keys";
import { PAINT } from "./palette";
import type { Part } from "./parts";
import { bendOf, wirePath, type Spot2 } from "./path";
import type { Wire } from "./types";

const OPACITY = 0.46;
const DASH = 0.2;
const DRAW = 0.45;
const FADE = 0.4;
const POINTS = 49;
export const BROKEN_AT = 0.42;

export interface WireHandle {
  readonly from: string;
  readonly to: string;
  readonly broken: boolean;
  length: number;
  at(share: number, out: Vector3): void;
}

export interface WireSet {
  find(from: string, to: string): { wire: WireHandle; reverse: boolean } | null;
  setPresent(keys: ReadonlySet<string>, instant: boolean, wait: number): void;
  route(via: ReadonlyMap<string, Spot2>, places: ReadonlyMap<string, Spot2>, instant: boolean): void;
  follow(share: number): void;
  update(dt: number): boolean;
}

interface Drawn extends WireHandle {
  wire: Wire;
  a: Part;
  b: Part;
  bend: Spot2;
  bends: { from: Spot2; to: Spot2 };
  xyz: Float32Array;
  along: Float32Array;
  dashes: Float32Array;
  geometry: BufferGeometry;
  material: LineMaterial;
  line: Line;
  shown: boolean;
  drawn: number;
  alpha: number;
  wait: number;
}

function trace(w: Drawn): void {
  const { xyz, along } = w;
  let [px, py, pz, sum] = [0, 0, 0, 0];
  wirePath(w.a, w.b, w.bend, w.wire.lift, POINTS, (i, x, y, z) => {
    const t = i / (POINTS - 1);
    if (i > 0) sum += Math.hypot(x - px, y - py, z - pz);
    xyz[i * 3] = x;
    xyz[i * 3 + 1] = y;
    xyz[i * 3 + 2] = z;
    along[i] = sum;
    w.dashes[i] = w.broken && t > BROKEN_AT && 1 - t > BROKEN_AT ? DASH * 0.8 : sum;
    [px, py, pz] = [x, y, z];
  });
  w.length = Math.max(sum, 0.01);
  w.geometry.getAttribute("position").needsUpdate = true;
  w.geometry.getAttribute("lineDistance").needsUpdate = true;
}

function makeWire(wire: Wire, a: Part, b: Part): Drawn {
  const xyz = new Float32Array(POINTS * 3);
  const along = new Float32Array(POINTS);
  const dashes = new Float32Array(POINTS);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(xyz, 3));
  geometry.setAttribute("lineDistance", new BufferAttribute(dashes, 1));
  const material = lineMaterial({ color: wire.broken ? PAINT.fail : INK, opacity: 0, dash: wire.dashed || wire.broken ? DASH : 0 });
  const line = new Line(geometry, material);
  line.frustumCulled = false;
  line.visible = false;
  const handle: Drawn = {
    from: wire.from,
    to: wire.to,
    broken: wire.broken ?? false,
    length: 1,
    wire,
    a,
    b,
    bend: { x: 0, z: 0 },
    bends: { from: { x: 0, z: 0 }, to: { x: 0, z: 0 } },
    xyz,
    along,
    dashes,
    geometry,
    material,
    line,
    shown: false,
    drawn: 0,
    alpha: 0,
    wait: 0,
    at(share, out) {
      const goal = clamp01(share) * handle.length;
      let i = Math.min(Math.max(1, Math.round(clamp01(share) * (POINTS - 1))), POINTS - 1);
      while (i > 1 && along[i - 1] > goal) i--;
      while (i < POINTS - 1 && along[i] < goal) i++;
      const gap = along[i] - along[i - 1] || 1;
      const t = clamp01((goal - along[i - 1]) / gap);
      const at = i * 3;
      out.set(xyz[at - 3] + (xyz[at] - xyz[at - 3]) * t, xyz[at - 2] + (xyz[at + 1] - xyz[at - 2]) * t, xyz[at - 1] + (xyz[at + 2] - xyz[at - 1]) * t);
    },
  };
  return handle;
}

export function createWires(root: Group, parts: ReadonlyMap<string, Part>, wires: readonly Wire[]): WireSet {
  const handles = new Map<string, Drawn>();
  for (const wire of wires) {
    const a = parts.get(wire.from);
    const b = parts.get(wire.to);
    if (!a || !b) throw new Error(`wire ${wire.from} to ${wire.to} has a missing end`);
    const made = makeWire(wire, a, b);
    root.add(made.line);
    handles.set(wireKey(wire.from, wire.to), made);
  }

  function apply(w: Drawn): void {
    w.line.visible = w.alpha > 0.01 && w.drawn > 0;
    w.material.uniforms.uOpacity.value = OPACITY * w.alpha * (w.broken ? 2 : 1);
    w.geometry.setDrawRange(0, Math.max(2, Math.ceil(POINTS * easeInOut(w.drawn))));
  }

  function follow(share: number): void {
    for (const w of handles.values()) {
      const { from, to } = w.bends;
      w.bend = { x: mix(from.x, to.x, share), z: mix(from.z, to.z, share) };
      if (w.line.visible || w.shown) trace(w);
    }
  }

  return {
    find(from, to) {
      const wire = handles.get(wireKey(from, to));
      return wire ? { wire, reverse: wire.from !== from } : null;
    },
    setPresent(keys, instant, wait) {
      for (const [key, w] of handles) {
        const shown = keys.has(key);
        if (shown && !w.shown) {
          w.drawn = instant ? 1 : 0;
          w.alpha = 1;
          w.wait = instant ? 0 : wait;
        }
        if (!shown && instant) w.alpha = 0;
        w.shown = shown;
        if (shown) trace(w);
        apply(w);
      }
    },
    route(via, places, instant) {
      for (const [key, w] of handles) {
        const [a, b] = [places.get(w.from) ?? w.a, places.get(w.to) ?? w.b];
        w.bends = { from: { ...w.bend }, to: bendOf(a, b, via.get(key) ?? null) };
        if (instant || !w.shown) w.bends.from = w.bends.to;
      }
      follow(instant ? 1 : 0);
    },
    follow,
    update(dt) {
      let moving = false;
      for (const w of handles.values()) {
        if (w.shown && w.drawn < 1) {
          moving = true;
          if (w.wait > 0) w.wait -= dt;
          else w.drawn = clamp01(w.drawn + dt / DRAW);
        } else if (!w.shown && w.alpha > 0) {
          moving = true;
          w.alpha = clamp01(w.alpha - dt / FADE);
        } else continue;
        apply(w);
      }
      return moving;
    },
  };
}
