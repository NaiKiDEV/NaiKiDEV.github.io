
import { Group, type Mesh } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, circleY, cylinderAt, merge, seeded, weighted, type Lamp } from "./draw";

const RACK = { w: 2.36, d: 1.6, base: 0.1, wall: 0.06, h: 0.5 };
const CART = { w: 0.46, h: 0.62, d: 1.24, pitch: 0.54 };
const DIAL = { r: 0.16, z: 0.12, h: 0.04 };
const STALE_SECONDS = 9;
const PROUD = 0.16;
const NAMES = ["useSunnyPlaces", "usePlaceForecast", "useTripPlan", "useDriveRoute"] as const;
const ASKED = [0.55, 0.25, 0.1, 0.1];

interface Cartridge {
  mesh: Mesh;
  hand: Group;
  lamp: Lamp;
  age: number;
  out: number;
}

const cartX = (i: number): number => (i - (NAMES.length - 1) / 2) * CART.pitch;

function rack(kit: Kit): void {
  const { w, d, base, wall, h } = RACK;
  const dividers = [1, 2, 3].map((i) => boxAt(0.03, h - 0.08, d - wall, (cartX(i - 1) + cartX(i)) / 2, base, wall / 2));
  kit.solid(
    merge([
      boxAt(w, base, d, 0, 0, 0),
      boxAt(wall, h, d, -w / 2 + wall / 2, base, 0),
      boxAt(wall, h, d, w / 2 - wall / 2, base, 0),
      boxAt(w - wall * 2, h, wall, 0, base, -d / 2 + wall / 2),
      ...dividers,
    ]),
    { tone: 0.3 },
  );
}

function keyStrip(i: number, z: number): number[] {
  const rand = seeded(17 + i * 101);
  const out: number[] = [];
  let x = -0.15;
  while (x < 0.15) {
    const tall = rand() < 0.3;
    out.push(x, 0.14, z, x, tall ? 0.34 : 0.3, z);
    x += 0.018 + rand() * 0.03;
  }
  return out;
}

function cartridge(kit: Kit, i: number): Cartridge {
  const top = CART.h;
  const front = CART.d / 2 + 0.002;
  const mesh = kit.box([CART.w, CART.h, CART.d], { at: [cartX(i), RACK.base, 0.08], tone: 0.66 });
  const marks = [0, Math.PI].flatMap((a) => {
    const [s, c] = [Math.sin(a), -Math.cos(a)];
    return [s * DIAL.r * 0.72, top + 0.003, DIAL.z + c * DIAL.r * 0.72, s * DIAL.r, top + 0.003, DIAL.z + c * DIAL.r];
  });
  mesh.add(kit.solid(cylinderAt(DIAL.r + 0.03, DIAL.h, 0, top, DIAL.z, 32), { tone: 0.34, edgeAngle: 40 }));
  const face = top + DIAL.h + 0.003;
  mesh.add(kit.lines([...circleY(0, face, DIAL.z, DIAL.r, 28), ...marks.map((v, k) => (k % 3 === 1 ? face : v))], { opacity: 0.85 }));
  const hand = new Group();
  hand.position.set(0, face + 0.001, DIAL.z);
  hand.add(kit.lines([0, 0, 0, 0, 0, -DIAL.r * 0.86, -0.012, 0, 0, 0.012, 0, 0], { opacity: 1 }));
  mesh.add(hand);
  mesh.add(kit.lines(keyStrip(i, front), { opacity: 0.6 }));
  const lamp = kit.indicator([cartX(i), RACK.base / 2, RACK.d / 2 + 0.002], { size: 0.045 });
  kit.inside(NAMES[i], [cartX(i), RACK.base + top + 0.05, 0.6]);
  return { mesh, hand, lamp, age: i * 0.23, out: 0 };
}

function build(kit: Kit): CustomBuild {
  rack(kit);
  const carts = NAMES.map((_, i) => cartridge(kit, i));
  kit.onArrive((flowId) => {
    if (flowId !== "ask") return;
    const c = carts[weighted(ASKED, Math.random())];
    c.age = 0;
    c.lamp.pulse(1);
  });
  kit.animate((dt) => {
    for (const c of carts) {
      c.age = Math.min(c.age + dt / STALE_SECONDS, 1);
      c.hand.rotation.y = -c.age * Math.PI * 2;
      const stale = c.age >= 1 ? 1 : 0;
      c.out += (stale - c.out) * (1 - Math.exp(-dt * 6));
      c.mesh.position.z = 0.08 + c.out * PROUD;
    }
  });
  return { top: RACK.base + CART.h };
}

export const hooksShape: PieceShape = { kind: "custom", build };

export const HOOKS_PORTS = {
  ask: [cartX(0) - 0.1, 0.5, RACK.d / 2 + 0.05] as Vec3,
  score: [-RACK.w / 2 - 0.02, 0.32, -0.1] as Vec3,
  persist: [RACK.w / 2 + 0.02, 0.32, 0] as Vec3,
};
