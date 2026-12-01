import { CylinderGeometry, type Mesh } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { arcXY, boxAt, circleY, cylinderAt, hline, liveLines, merge, notchedPlate, rectXY, seeded, type Lamp } from "./draw";
import { shared } from "./layout";

const ARENA = { r: 1.3, h: 0.12, z: 0.25 };
const HUD = { w: 2.6, h: 1.45, y: 0.12, z: -1.05, t: 0.03 };
const FRONT = HUD.z + HUD.t / 2 + 0.012;
const BAR = { x0: -1.18, w: 0.86, h: 0.055, hp: 1.4, xp: 1.27 };
const CHIPS = [0.36, 0.69, 1.02];
const CHIP = { y: 1.4, w: 0.3, h: 0.13 };
const ABILITIES = [-0.32, 0, 0.32];
const ABILITY = { y: 0.36, size: 0.2, ring: 0.15 };
const BANNER = { y: 1.08, w: 0.84, h: 0.12 };
const STORE = { x: 1.7, z: 0.85, w: 0.5, h: 0.42 };
const ENEMIES = 8;
const COOLDOWN_STEPS = 40;

export const GAME_PORTS = {
  snapshots: [STORE.x + 0.1, STORE.h + 0.2, STORE.z] as Vec3,
  statChip: [CHIPS[1], CHIP.y, FRONT + 0.03] as Vec3,
  banner: [0, BANNER.y, FRONT + 0.03] as Vec3,
};

interface Enemy {
  mesh: Mesh;
  angle: number;
  radius: number;
  speed: number;
}

function arena(kit: Kit): void {
  kit.cylinder(ARENA.r, ARENA.h, { at: [0, 0, ARENA.z], tone: 0.22, segments: 64 });
  const marks: number[] = [...circleY(0, ARENA.h + 0.003, ARENA.z, ARENA.r * 0.82, 56)];
  for (let x = -1; x <= 1; x += 0.5) {
    for (let z = -1; z <= 1; z += 0.5) {
      if (Math.hypot(x, z) > 1.0) continue;
      marks.push(x - 0.04, ARENA.h + 0.003, ARENA.z + z, x + 0.04, ARENA.h + 0.003, ARENA.z + z, x, ARENA.h + 0.003, ARENA.z + z - 0.04, x, ARENA.h + 0.003, ARENA.z + z + 0.04);
    }
  }
  kit.lines(marks, { opacity: 0.35 });
}

function hudFrame(kit: Kit): void {
  const feet = [-1, 1].map((s) => boxAt(0.3, HUD.y, 0.24, s * (HUD.w / 2 - 0.2), 0, HUD.z));
  kit.solid(merge(feet), { tone: 0.46 });
  kit.box([HUD.w, HUD.h, HUD.t], { at: [0, HUD.y, HUD.z], glass: true, tone: 0.6 });
  const plates = [
    ...CHIPS.map((x) => notchedPlate(CHIP.w, CHIP.h, 0.035, 0.02).translate(x, CHIP.y, FRONT)),
    ...ABILITIES.map((x) => notchedPlate(ABILITY.size, ABILITY.size, 0.04, 0.03).translate(x, ABILITY.y, FRONT)),
  ];
  kit.solid(merge(plates), { tone: 0.62, edgeAngle: 40 });
  const frames: number[] = [];
  for (const y of [BAR.hp, BAR.xp]) frames.push(...rectXY(BAR.x0, y - BAR.h / 2, BAR.x0 + BAR.w, y + BAR.h / 2, FRONT));
  frames.push(...rectXY(BAR.x0 - 0.07, BAR.xp - 0.1, BAR.x0 + BAR.w + 0.07, BAR.hp + 0.12, FRONT));
  for (const x of ABILITIES) {
    for (let k = 0; k < COOLDOWN_STEPS; k++) {
      const a = (k / COOLDOWN_STEPS) * Math.PI * 2;
      const [r0, r1] = [ABILITY.ring, ABILITY.ring + 0.025];
      frames.push(x + Math.cos(a) * r0, ABILITY.y + Math.sin(a) * r0, FRONT, x + Math.cos(a) * r1, ABILITY.y + Math.sin(a) * r1, FRONT);
    }
  }
  kit.lines(frames, { opacity: 0.55 });
}

function fillBar(kit: Kit, y: number): Mesh {
  const bar = kit.solid(boxAt(1, BAR.h - 0.02, 0.02, 0.5, -(BAR.h - 0.02) / 2, 0), { at: [BAR.x0 + 0.01, y, FRONT], tone: 0.86, noEdges: true, castShadow: false });
  bar.scale.x = BAR.w - 0.02;
  return bar;
}

function enemies(kit: Kit): Enemy[] {
  const rand = seeded(23);
  const shape = new CylinderGeometry(0.075, 0.075, 0.07, 4);
  return Array.from({ length: ENEMIES }, () => {
    const mesh = kit.solid(shape.clone().translate(0, 0.035, 0), { tone: 0.58, edgeAngle: 30 });
    return { mesh, angle: rand() * Math.PI * 2, radius: 0.4 + rand() * 0.5, speed: 0.08 + rand() * 0.12 };
  });
}

function build(kit: Kit): CustomBuild {
  arena(kit);
  hudFrame(kit);
  const hp = fillBar(kit, BAR.hp);
  const xp = fillBar(kit, BAR.xp);
  const banner = kit.solid(notchedPlate(BANNER.w, BANNER.h, 0.04, 0.02), { at: [0, BANNER.y, FRONT], tone: 0.8 });
  const player = kit.solid(new CylinderGeometry(0.13, 0.13, 0.08, 3).translate(0, 0.04, 0), { at: [0, ARENA.h, ARENA.z], tone: 0.9 });
  const foes = enemies(kit);
  kit.solid(boxAt(STORE.w, STORE.h, STORE.w, STORE.x, 0, STORE.z), { tone: 0.5 });
  const wheel = kit.solid(cylinderAt(0.17, 0.05, 0, 0, 0, 28), { at: [STORE.x, STORE.h, STORE.z], tone: 0.72, edgeAngle: 40 });
  wheel.add(kit.lines([0, 0.053, 0, 0.16, 0.053, 0], { opacity: 0.9 }));
  const storeLamp: Lamp = kit.indicator([STORE.x, STORE.h + 0.1, STORE.z + 0.18], { size: 0.06 });
  const chipLamps: Lamp[] = CHIPS.map((x) => kit.indicator([x + CHIP.w / 2 - 0.04, CHIP.y + CHIP.h / 2 + 0.03, FRONT + 0.02], { size: 0.035 }));
  const rings = liveLines(kit, 80, 0.95);
  const chipValues = liveLines(kit, 6, 0.9);
  kit.inside("arena", [-ARENA.r * 0.7, ARENA.h + 0.15, ARENA.z + ARENA.r * 0.7]);
  kit.inside("HUD", [-HUD.w / 2 + 0.1, HUD.y + HUD.h + 0.15, HUD.z]);
  kit.inside("game store", [STORE.x, STORE.h + 0.35, STORE.z]);

  const rand = seeded(41);
  const state = { hp: 0.82, hpShown: 0.82, xp: 0.3, xpShown: 0.3, cooldown: [24, 8, 33], chips: [0.12, 0.2, 0.16], banner: 0, field: 0 };
  const drawRings = (): void => {
    const pts = ABILITIES.flatMap((x, i) => (state.cooldown[i] > 0 ? arcXY(x, ABILITY.y, ABILITY.ring - 0.03, Math.PI / 2, (-Math.PI * 2 * state.cooldown[i]) / COOLDOWN_STEPS, FRONT + 0.03, 32) : []));
    rings.set(pts);
  };
  const drawChips = (): void => chipValues.set(CHIPS.flatMap((x, i) => hline(x - 0.1, x - 0.1 + state.chips[i], CHIP.y, FRONT + 0.023)));
  drawRings();
  drawChips();
  kit.onDepart((flowId) => {
    if (flowId !== "snapshots") return;
    shared.snapshots += 1;
    storeLamp.pulse(1);
    state.cooldown = state.cooldown.map((c) => (c <= 0 ? COOLDOWN_STEPS : c - 1));
    drawRings();
    state.field = (state.field + 1) % 3;
    if (state.field === 0) state.hp = Math.max(0.25, Math.min(1, state.hp + (rand() - 0.6) * 0.2));
    if (state.field === 1) {
      state.xp += 0.14;
      if (state.xp > 1) [state.xp, state.banner] = [0.05, 1.6];
    }
    const chip = Math.floor(rand() * CHIPS.length);
    state.chips[chip] = 0.08 + rand() * 0.14;
    chipLamps[chip].pulse(0.9);
    drawChips();
  });
  let time = 0;
  kit.animate((dt) => {
    time += dt;
    wheel.rotation.y -= dt * 9;
    const k = 1 - Math.exp(-dt * 6);
    state.hpShown += (state.hp - state.hpShown) * k;
    state.xpShown += (state.xp - state.xpShown) * k;
    hp.scale.x = Math.max((BAR.w - 0.02) * state.hpShown, 0.001);
    xp.scale.x = Math.max((BAR.w - 0.02) * state.xpShown, 0.001);
    state.banner = Math.max(state.banner - dt, 0);
    banner.scale.x = Math.max(Math.min(state.banner * 3, 1), 0.001);
    banner.visible = state.banner > 0;
    const px = Math.cos(time * 0.6) * 0.35;
    const pz = ARENA.z + Math.sin(time * 0.9) * 0.3;
    player.position.set(px, ARENA.h, pz);
    player.rotation.y = -time * 0.6;
    for (const e of foes) {
      e.radius -= e.speed * dt;
      e.angle += dt * 0.25;
      if (e.radius < 0.22) e.radius = 0.9;
      e.mesh.position.set(px + Math.cos(e.angle) * e.radius, ARENA.h, pz + Math.sin(e.angle) * e.radius * 0.8);
      e.mesh.rotation.y = time * 2;
    }
  });
  return { top: HUD.y + HUD.h };
}

export const gameShape: PieceShape = { kind: "custom", build };
