import { LatheGeometry, SphereGeometry, TorusGeometry, Vector2, type BufferGeometry } from "three";
import { ring } from "../../scene/kit";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, merge, type Lamp } from "./draw";

const R = 2.1;
const RING = { inner: 1.94, outer: 2.28, h: 0.16 };
const RIB = 0.035;
const ARCHES = 4;
const SLOTS = [
  { name: "app shell", angle: -0.62 },
  { name: "map tiles", angle: -0.36 },
  { name: "cities.json", angle: -0.1 },
] as const;
const GATE_ANGLE = 0.6;
const USE_RATE = 0.7;
const SWR_DELAY = 0.4;

const onRing = (angle: number, r: number, y: number): Vec3 => [Math.sin(angle) * r, y, Math.cos(angle) * r];

function baseRing(): BufferGeometry {
  const { inner, outer, h } = RING;
  const profile = [new Vector2(inner, 0), new Vector2(outer, 0), new Vector2(outer, h), new Vector2(inner, h), new Vector2(inner, 0)];
  return new LatheGeometry(profile, 72);
}

function ribs(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < ARCHES; i++) {
    parts.push(new TorusGeometry(R, RIB, 6, 40, Math.PI).rotateY((i / ARCHES) * Math.PI).translate(0, RING.h, 0));
  }
  const hoopAt = 0.5;
  parts.push(new TorusGeometry(R * Math.cos(hoopAt), RIB, 6, 64).rotateX(Math.PI / 2).translate(0, RING.h + R * Math.sin(hoopAt), 0));
  parts.push(new TorusGeometry(0.22, RIB * 1.4, 6, 24).rotateX(Math.PI / 2).translate(0, RING.h + Math.sqrt(R * R - 0.22 * 0.22), 0));
  return merge(parts);
}

function ribLines(): number[] {
  const out: number[] = [];
  const n = 32;
  for (let i = 0; i < ARCHES; i++) {
    const turn = (i / ARCHES) * Math.PI;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI;
      const b = ((k + 1) / n) * Math.PI;
      const p = (t: number): number[] => [Math.cos(t) * R * Math.cos(turn), RING.h + Math.sin(t) * R, -Math.cos(t) * R * Math.sin(turn)];
      out.push(...p(a), ...p(b));
    }
  }
  out.push(...ring(R * Math.cos(0.5), RING.h + R * Math.sin(0.5), 64));
  return out;
}

function build(kit: Kit): CustomBuild {
  kit.solid(baseRing(), { tone: 0.4 });
  kit.lines(ring((RING.inner + RING.outer) / 2, RING.h + 0.003, 96), { opacity: 0.35 });
  kit.solid(ribs(), { tone: 0.66, noEdges: true });
  kit.lines(ribLines(), { opacity: 0.75 });
  kit.solid(new SphereGeometry(R, 40, 12, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, RING.h, 0), { glass: true, noEdges: true, pickable: false });

  const mid = (RING.inner + RING.outer) / 2;
  const slotGeometry = SLOTS.map((s) => boxAt(0.2, 0.14, 0.2, 0, 0, 0).rotateY(s.angle).translate(...onRing(s.angle, mid, RING.h)));
  const gate = [-0.17, 0.17].map((dx) => boxAt(0.06, 0.42, 0.3, dx, 0, 0));
  gate.push(boxAt(0.4, 0.07, 0.3, 0, 0.42, 0));
  const gateGeometry = merge(gate).rotateY(GATE_ANGLE).translate(...onRing(GATE_ANGLE, mid, RING.h));
  kit.solid(merge([...slotGeometry, gateGeometry]), { tone: 0.7 });

  const lamps: Lamp[] = SLOTS.map((s) => kit.indicator(onRing(s.angle, mid, RING.h + 0.15), { size: 0.055 }));
  SLOTS.forEach((s) => kit.inside(s.name, onRing(s.angle, RING.outer + 0.05, RING.h + 0.1)));
  const [shell, tiles, cities] = lamps;

  let due = 0.4;
  let revalidate = -1;
  kit.animate((dt) => {
    shell.pulse(0.45);
    due -= dt * USE_RATE;
    if (due <= 0) {
      due += 0.6 + Math.random() * 0.8;
      if (Math.random() < 0.65) tiles.pulse(1);
      else {
        cities.pulse(1);
        revalidate = SWR_DELAY;
      }
    }
    if (revalidate >= 0) {
      revalidate -= dt;
      if (revalidate < 0) cities.pulse(0.7);
    }
  });
  return { top: RING.h + R };
}

export const swShape: PieceShape = { kind: "custom", build };

export const SW_GATE: Vec3 = onRing(GATE_ANGLE, (RING.inner + RING.outer) / 2, RING.h + 0.2);
