import { CylinderGeometry, Group, IcosahedronGeometry, OctahedronGeometry, type BufferGeometry, type Mesh } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { approach, boxAt, circleXZ, cylinderAt, rectXZ, seeded } from "./draw";
import { orrery, REALM_FROM, TIER_COUNT } from "./state";

const PLATE = { w: 4.4, h: 0.1, d: 4.2 };
const ORBIT_Y = 0.5;
const CORE = { r: 0.26, y: ORBIT_Y };
const RING0 = 0.48;
const RING_STEP = 0.118;
const SLOTS = 2;
const PIXEL = 0.2;
const HUB = { x: -1.92, z: 0.5, w: 0.4, h: 0.42, d: 0.6 };
const START = [2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 0, 0, 0, 0];
const OPEN_TIERS = REALM_FROM;
const MAX_SHOWN = 18;

export const SCENE_HUB: Vec3 = [HUB.x, HUB.h + 0.08, HUB.z];
export const SCENE_READ: Vec3 = [HUB.x - HUB.w / 2 - 0.04, HUB.h * 0.6, HUB.z + 0.12];

const ringRadius = (i: number): number => RING0 + i * RING_STEP;
const ringSpeed = (i: number): number => Math.max(0.9 * Math.pow(0.8, i), 0.05);

function bodyGeometry(tier: number): BufferGeometry {
  if (tier < 2) return new IcosahedronGeometry(0.06 + tier * 0.015, 0);
  if (tier < 5) return new IcosahedronGeometry(0.085 + (tier - 2) * 0.022, 1);
  if (tier < 8) return new CylinderGeometry(0.15, 0.15, 0.03, 24).rotateX(0.45);
  if (tier < REALM_FROM) return new IcosahedronGeometry(0.15, 2);
  return new OctahedronGeometry(0.13, 0);
}

function pixelGrid(): number[] {
  const out: number[] = [];
  const y = PLATE.h + 0.003;
  for (let x = -PLATE.w / 2 + PIXEL; x < PLATE.w / 2 - 0.01; x += PIXEL) out.push(x, y, -PLATE.d / 2, x, y, PLATE.d / 2);
  for (let z = -PLATE.d / 2 + PIXEL; z < PLATE.d / 2 - 0.01; z += PIXEL) out.push(-PLATE.w / 2, y, z, PLATE.w / 2, y, z);
  return out;
}

function orbitLines(from: number, to: number): number[] {
  const out: number[] = [];
  for (let i = from; i < to; i++) out.push(...circleXZ(ringRadius(i), ORBIT_Y, 64 + i * 4));
  return out;
}

interface Body {
  tier: number;
  mesh: Mesh;
  angle: number;
  on: boolean;
  size: number;
}

function makeBodies(kit: Kit, rings: Group[]): Body[] {
  const rand = seeded(7);
  const bodies: Body[] = [];
  rings.forEach((ring, tier) => {
    for (let k = 0; k < SLOTS; k++) {
      const angle = (k / SLOTS) * Math.PI * 2 + rand() * 1.2;
      const faint = tier >= REALM_FROM - 2;
      const mesh = kit.solid(bodyGeometry(tier), { tone: faint ? 0.7 : 0.82, glass: tier >= REALM_FROM, castShadow: false });
      ring.add(mesh);
      const on = k < START[tier];
      mesh.scale.setScalar(on ? 1 : 0.001);
      mesh.visible = on;
      bodies.push({ tier, mesh, angle, on, size: on ? 1 : 0 });
    }
  });
  return bodies;
}

function reveal(bodies: Body[]): void {
  const hidden = bodies.filter((b) => !b.on && b.tier < OPEN_TIERS);
  const shown = bodies.filter((b) => b.on && b.size > 0.95);
  if (hidden.length === 0 || shown.length >= MAX_SHOWN) {
    const spare = shown.filter((b) => b.tier >= 2);
    const drop = spare[Math.floor(Math.random() * spare.length)];
    if (drop) drop.on = false;
    return;
  }
  const pick = hidden[Math.floor(Math.random() * hidden.length)];
  pick.on = true;
  pick.mesh.visible = true;
}

function build(kit: Kit): CustomBuild {
  kit.solid(boxAt(PLATE.w, PLATE.h, PLATE.d, 0, 0, 0), { tone: 0.2 });
  kit.lines(pixelGrid(), { opacity: 0.1 });
  kit.lines(rectXZ(-PLATE.w / 2 + 0.12, -PLATE.d / 2 + 0.12, PLATE.w / 2 - 0.12, PLATE.d / 2 - 0.12, PLATE.h + 0.004), { opacity: 0.5 });
  kit.solid(cylinderAt(0.05, CORE.y - PLATE.h, 0, PLATE.h, 0, 12), { tone: 0.5 });
  const core = kit.solid(new IcosahedronGeometry(CORE.r, 2), { tone: 0.9, at: [0, CORE.y, 0] });
  kit.lines(orbitLines(0, REALM_FROM), { opacity: 0.75 });
  kit.lines(orbitLines(REALM_FROM, TIER_COUNT), { opacity: 0.45, dash: 0.08 });
  kit.solid(boxAt(HUB.w, HUB.h, HUB.d, HUB.x, 0, HUB.z), { tone: 0.6 });
  const hubLamp = kit.indicator([HUB.x, HUB.h + 0.012, HUB.z + 0.12], { size: 0.06 });
  const coreLamp = kit.indicator([0, CORE.y + CORE.r + 0.06, 0], { size: 0.1 });

  const rings = Array.from({ length: TIER_COUNT }, () => {
    const g = new Group();
    g.position.y = ORBIT_Y;
    kit.group.add(g);
    return g;
  });
  const bodies = makeBodies(kit, rings);

  kit.inside("WorldScene, alive guard", [HUB.x, HUB.h, HUB.z + HUB.d / 2]);
  kit.inside("mass core", [0, CORE.y, CORE.r]);
  kit.inside("one orbit per tier", [ringRadius(6), ORBIT_Y, 0]);
  kit.inside("Aether to Monad, locked", [0, ORBIT_Y, ringRadius(12)]);
  kit.inside("Pixelate filter", [PLATE.w / 2 - 0.5, PLATE.h, PLATE.d / 2 - 0.3]);

  kit.onArrive((flowId) => {
    if (flowId !== "broadcast") return;
    hubLamp.pulse(1);
    reveal(bodies);
    coreLamp.pulse(0.6);
  });
  kit.onDepart((flowId) => {
    if (flowId === "read") hubLamp.pulse(0.6);
  });

  kit.animate((dt) => {
    const pull = 1 - orrery.implode;
    rings.forEach((ring, i) => {
      if (!orrery.paused) ring.rotation.y += dt * ringSpeed(i);
    });
    for (const b of bodies) {
      b.size = approach(b.size, b.on ? 1 : 0, 6, dt);
      if (!b.on && b.size < 0.02) b.mesh.visible = false;
      const r = ringRadius(b.tier) * Math.max(pull, 0.001);
      b.mesh.position.set(Math.cos(b.angle) * r, 0, Math.sin(b.angle) * r);
      b.mesh.scale.setScalar(Math.max(b.size * (0.25 + 0.75 * pull), 0.001));
      if (!orrery.paused) b.mesh.rotation.y += dt * 0.6;
    }
    core.scale.setScalar(1 + orrery.implode * 0.5);
  });
  return { top: CORE.y + CORE.r + 0.1 };
}

export const orreryShape: PieceShape = { kind: "custom", build };
