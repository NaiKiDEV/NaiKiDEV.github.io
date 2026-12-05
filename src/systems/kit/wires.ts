import { BufferGeometry, CatmullRomCurve3, Line, Vector3, type Group } from "three";
import { lineMaterial, type LineMaterial } from "../../scene/materials";
import type { SystemPiece, Wire } from "./types";

const PORT_Y = 0.3;
const GAP = 0.12;
const OPACITY = 0.34;
const DASH = 0.2;
const EASE = 5;

export interface WireHandle {
  from: string;
  to: string;
  curve: CatmullRomCurve3;
  length: number;
  material: LineMaterial;
  line: Line;
  presence: { now: number; target: number };
}

export interface WireSet {
  find(from: string, to: string): { wire: WireHandle; reverse: boolean } | null;
  setPresent(keys: ReadonlySet<string>): void;
  settle(): void;
  update(dt: number): void;
}

export const wireKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

function reach(piece: SystemPiece, toward: Vector3): Vector3 {
  const [px, , pz] = piece.position;
  const dx = toward.x - px;
  const dz = toward.z - pz;
  const len = Math.hypot(dx, dz) || 1;
  const [w, d] = piece.footprint;
  const edge = piece.round ? w / 2 : Math.min(Math.abs(dx) > 1e-6 ? w / 2 / Math.abs(dx / len) : Infinity, Math.abs(dz) > 1e-6 ? d / 2 / Math.abs(dz / len) : Infinity);
  const r = Math.min(edge, len * 0.45) + GAP;
  return new Vector3(px + (dx / len) * r, PORT_Y, pz + (dz / len) * r);
}

function path(from: SystemPiece, to: SystemPiece, wire: Wire): Vector3[] {
  const a = new Vector3(from.position[0], PORT_Y, from.position[2]);
  const b = new Vector3(to.position[0], PORT_Y, to.position[2]);
  if (wire.bend) {
    const bend = new Vector3(...wire.bend);
    return [reach(from, bend), bend, reach(to, bend)];
  }
  const start = reach(from, b);
  const end = reach(to, a);
  const mid = start.clone().lerp(end, 0.5);
  mid.y += wire.lift ?? 0.25 + start.distanceTo(end) * 0.04;
  return [start, mid, end];
}

export function createWires(root: Group, pieces: ReadonlyMap<string, SystemPiece>, wires: readonly Wire[]): WireSet {
  const handles = new Map<string, WireHandle>();
  for (const wire of wires) {
    const from = pieces.get(wire.from);
    const to = pieces.get(wire.to);
    if (!from || !to) throw new Error(`wire ${wire.from} to ${wire.to} has a missing end`);
    const curve = new CatmullRomCurve3(path(from, to, wire), false, "centripetal");
    const material = lineMaterial({ opacity: 0, dash: wire.dashed ? DASH : 0 });
    const line = new Line(new BufferGeometry().setFromPoints(curve.getSpacedPoints(120)), material);
    line.computeLineDistances();
    line.visible = false;
    root.add(line);
    handles.set(wireKey(wire.from, wire.to), { from: wire.from, to: wire.to, curve, length: curve.getLength(), material, line, presence: { now: 0, target: 0 } });
  }

  function apply(w: WireHandle): void {
    w.material.uniforms.uOpacity.value = OPACITY * w.presence.now;
    w.line.visible = w.presence.now > 0.01;
  }

  return {
    find(from, to) {
      const wire = handles.get(wireKey(from, to));
      return wire ? { wire, reverse: wire.from !== from } : null;
    },
    setPresent(keys) {
      for (const [key, w] of handles) w.presence.target = keys.has(key) ? 1 : 0;
    },
    settle() {
      for (const w of handles.values()) {
        w.presence.now = w.presence.target;
        apply(w);
      }
    },
    update(dt) {
      const k = 1 - Math.exp(-dt * EASE);
      for (const w of handles.values()) {
        if (w.presence.now === w.presence.target) continue;
        w.presence.now += (w.presence.target - w.presence.now) * k;
        if (Math.abs(w.presence.now - w.presence.target) < 1e-3) w.presence.now = w.presence.target;
        apply(w);
      }
    },
  };
}
