import { Group } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { approach, boxAt, circleXZ, cylinderAt, merge } from "./draw";
import { economy, REALM_FROM, TIER_COUNT } from "./state";

const PLATE = { w: 4.0, h: 0.1, d: 1.9 };
const STEP = { w: 0.215, d: 0.72, z: -0.4, x0: 1.42, h0: 0.14, rise: 0.082 };
const HOPPER = { x: 1.82, r: 0.2, h: 0.28 };
const DIAL = { x: -0.2, z: 0.48, r: 0.46, notches: 120 };
const WAVE_SPEED = 22;
const SWEEP_SECONDS = 2;

export const ECONOMY_IN: Vec3 = [stepX(TIER_COUNT - 1), stepTop(TIER_COUNT - 1) + 0.06, STEP.z];

function stepX(i: number): number {
  return STEP.x0 - i * STEP.w;
}

function stepTop(i: number): number {
  return PLATE.h + STEP.h0 + i * STEP.rise;
}

function steps(from: number, to: number) {
  const parts = [];
  for (let i = from; i < to; i++) parts.push(boxAt(STEP.w - 0.012, stepTop(i) - PLATE.h, STEP.d, stepX(i), PLATE.h, STEP.z));
  return merge(parts);
}

function dialMarks(): number[] {
  const y = PLATE.h + 0.004;
  const out = [...circleXZ(DIAL.r, y, 72, DIAL.x, DIAL.z), ...circleXZ(0.05, y, 16, DIAL.x, DIAL.z)];
  for (let i = 0; i < DIAL.notches; i++) {
    const a = (i / DIAL.notches) * Math.PI * 2;
    const r0 = i % 10 === 0 ? DIAL.r * 0.8 : DIAL.r * 0.9;
    out.push(DIAL.x + Math.cos(a) * r0, y, DIAL.z + Math.sin(a) * r0, DIAL.x + Math.cos(a) * DIAL.r * 0.98, y, DIAL.z + Math.sin(a) * DIAL.r * 0.98);
  }
  return out;
}

function build(kit: Kit): CustomBuild {
  kit.solid(boxAt(PLATE.w, PLATE.h, PLATE.d, 0, 0, 0), { tone: 0.28 });
  kit.solid(steps(0, REALM_FROM), { tone: 0.64 });
  kit.solid(steps(REALM_FROM, TIER_COUNT), { tone: 0.42 });
  kit.solid(cylinderAt(HOPPER.r, HOPPER.h, HOPPER.x, PLATE.h, STEP.z, 32), { tone: 0.75 });
  kit.lines(circleXZ(HOPPER.r * 0.7, PLATE.h + HOPPER.h + 0.003, 28, HOPPER.x, STEP.z), { opacity: 0.6 });
  kit.lines(dialMarks(), { opacity: 0.55 });

  const pointer = new Group();
  pointer.position.set(DIAL.x, PLATE.h, DIAL.z);
  kit.group.add(pointer);
  pointer.add(kit.box([DIAL.r * 0.85, 0.04, 0.05], { tone: 0.92, at: [DIAL.r * 0.42, 0, 0] }));

  const lamps = Array.from({ length: TIER_COUNT }, (_, i) => kit.indicator([stepX(i), stepTop(i) + 0.012, STEP.z + STEP.d * 0.3], { size: 0.05 }));
  const massLamp = kit.indicator([HOPPER.x, PLATE.h + HOPPER.h + 0.02, STEP.z], { size: 0.08 });

  kit.inside("advance()", [stepX(TIER_COUNT - 1), stepTop(TIER_COUNT - 1), STEP.z + STEP.d / 2]);
  kit.inside("simulate(): 120 steps", [DIAL.x, PLATE.h + 0.05, DIAL.z + DIAL.r]);
  kit.inside("globalMultiplier()", [stepX(7), stepTop(7), STEP.z + STEP.d / 2]);
  kit.inside("bulkCostOfTier()", [-1.5, PLATE.h, PLATE.d / 2]);
  kit.inside("dmGainOf()", [HOPPER.x, PLATE.h + HOPPER.h, STEP.z + HOPPER.r]);

  const waves: number[] = [];
  let angle = 0;
  let sweepClock = 0;
  const stepAngle = (Math.PI * 2) / DIAL.notches;

  kit.onArrive((flowId) => {
    if (flowId !== "advance") return;
    waves.push(TIER_COUNT - 1);
    if (!economy.sweep) angle -= stepAngle;
  });

  kit.animate((dt) => {
    if (economy.sweep) {
      angle -= (Math.PI * 2 * dt) / SWEEP_SECONDS;
      sweepClock += dt;
      if (sweepClock > 0.09) {
        sweepClock = 0;
        waves.push(TIER_COUNT - 1);
      }
    }
    pointer.rotation.y = approach(pointer.rotation.y, angle, economy.sweep ? 40 : 12, dt);
    for (let w = waves.length - 1; w >= 0; w--) {
      const before = Math.ceil(waves[w]);
      waves[w] -= dt * WAVE_SPEED;
      const after = Math.ceil(waves[w]);
      for (let i = Math.min(before, TIER_COUNT - 1); i >= Math.max(after, 0); i--) lamps[i].pulse(0.8);
      if (waves[w] < 0) {
        massLamp.pulse(1);
        waves.splice(w, 1);
      }
    }
  });
  return { top: stepTop(TIER_COUNT - 1) };
}

export const economyShape: PieceShape = { kind: "custom", build };
