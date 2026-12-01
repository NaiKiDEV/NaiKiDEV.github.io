import { CylinderGeometry, Group, type BufferGeometry } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, circleXY, frameGeometry, merge, smooth, snap, type Lamp } from "./draw";
import { shared } from "./layout";

const BED = { w: 5.4, h: 0.14, d: 1.5 };
const RAIL = { y: BED.h, h: 0.16, d: 0.1 };
export const OPENING = { w: 1.1, h: 0.78, y: 0.38, z: 0.24, border: 0.08, depth: 0.1 };
const RAMP = 0.5;
const CELL = 0.075;
const ANGLE = (15 * Math.PI) / 180;
const STRIP = { length: OPENING.w + RAMP * 2, t: 0.03, z: 0 };
const TRAVEL = OPENING.w / 2 + STRIP.length / 2;
const MOTOR = { x: -BED.w / 2 + 0.3, z: -0.48, w: 0.4, h: 0.5, d: 0.36 };
const RACK = { x: 1.45, z: -0.5, w: 1.7, slots: 20, filled: 3 };
const PHASE = { cover: 0.6, hold: 0.3, reveal: 0.6, mount: 0.3 };

export const HALFTONE_PORTS = {
  transition: [MOTOR.x, BED.h + MOTOR.h + 0.08, MOTOR.z] as Vec3,
  ink: [-BED.w / 2 + 0.1, 0.3, BED.d / 2 - 0.15] as Vec3,
};

export const OPENING_CENTER: Vec3 = [0, OPENING.y + OPENING.h / 2, OPENING.z];

function coverage(distance: number): number {
  const t = Math.min(Math.max(distance / RAMP, 0), 1);
  return 1 - t * t * (3 - 2 * t);
}

function rampDots(): { centers: [number, number, number][] } {
  const centers: [number, number, number][] = [];
  const [cos, sin] = [Math.cos(ANGLE), Math.sin(ANGLE)];
  const steps = Math.ceil(STRIP.length / CELL);
  const half = OPENING.w / 2;
  for (let i = -steps; i <= steps; i++) {
    for (let j = -steps; j <= steps; j++) {
      const x = i * CELL * cos - j * CELL * sin;
      const y = i * CELL * sin + j * CELL * cos;
      if (Math.abs(y) > OPENING.h / 2 - CELL * 0.3 || Math.abs(x) < half || Math.abs(x) > half + RAMP) continue;
      const cov = coverage(Math.abs(x) - half);
      const r = Math.min(CELL * Math.sqrt(cov / Math.PI) * 1.15, CELL * 0.62);
      if (r < CELL * 0.08) continue;
      centers.push([x, y, r]);
    }
  }
  return { centers };
}

function stripGroup(kit: Kit): Group {
  const strip = new Group();
  strip.position.set(-TRAVEL, OPENING.y + OPENING.h / 2, STRIP.z);
  kit.group.add(strip);
  const { length, t } = STRIP;
  const bars = merge([boxAt(length, 0.03, 0.05, 0, -OPENING.h / 2 - 0.03, 0), boxAt(length, 0.03, 0.05, 0, OPENING.h / 2, 0)]);
  strip.add(kit.solid(bars, { tone: 0.6 }));
  strip.add(kit.solid(boxAt(OPENING.w, OPENING.h, t, 0, -OPENING.h / 2, 0), { tone: 0.14 }));
  const { centers } = rampDots();
  const dots: BufferGeometry[] = centers.map(([x, y, r]) => new CylinderGeometry(r, r, 0.022, 10).rotateX(Math.PI / 2).translate(x, y, 0));
  strip.add(kit.solid(merge(dots), { tone: 0.86, noEdges: true, castShadow: false }));
  const rings = centers.flatMap(([x, y, r]) => circleXY(x, y, r, 0.012, 10));
  strip.add(kit.lines(rings, { opacity: 0.75 }));
  return strip;
}

function press(kit: Kit): void {
  const posts = [-1, 1].map((s) => boxAt(0.06, OPENING.y - BED.h - OPENING.border, 0.06, s * (OPENING.w / 2 + OPENING.border / 2), BED.h, OPENING.z));
  kit.solid(merge([boxAt(BED.w, BED.h, BED.d, 0, 0, 0), boxAt(BED.w - 0.3, RAIL.h, RAIL.d, 0, RAIL.y, 0), ...posts]), { tone: 0.44 });
  kit.solid(frameGeometry(OPENING.w, OPENING.h, OPENING.border, OPENING.depth).translate(0, OPENING.y + OPENING.h / 2, OPENING.z), { tone: 0.62 });
  kit.solid(boxAt(MOTOR.w, MOTOR.h, MOTOR.d, MOTOR.x, BED.h, MOTOR.z), { tone: 0.56 });
  const rackSlot = RACK.w / RACK.slots;
  const plates = Array.from({ length: RACK.filled }, (_, k) => boxAt(0.025, 0.42, 0.2, RACK.x - RACK.w / 2 + rackSlot * (k + 0.5), BED.h + 0.06, RACK.z));
  kit.solid(merge([boxAt(RACK.w, 0.06, 0.26, RACK.x, BED.h, RACK.z), ...plates]), { tone: 0.66, edgeAngle: 40 });
  const dividers: number[] = [];
  for (let k = 0; k <= RACK.slots; k++) {
    const x = RACK.x - RACK.w / 2 + rackSlot * k;
    dividers.push(x, BED.h + 0.062, RACK.z - 0.12, x, BED.h + 0.062, RACK.z + 0.12);
  }
  kit.lines(dividers, { opacity: 0.5 });
}

function build(kit: Kit): CustomBuild {
  press(kit);
  const strip = stripGroup(kit);
  const frameLamp: Lamp = kit.indicator([0, OPENING.y + OPENING.h + OPENING.border + 0.05, OPENING.z], { size: 0.06 });
  const motorLamp: Lamp = kit.indicator([MOTOR.x, BED.h + MOTOR.h + 0.04, MOTOR.z + MOTOR.d / 2 - 0.06], { size: 0.055 });
  const rackSlot = RACK.w / RACK.slots;
  const cacheLamps: Lamp[] = Array.from({ length: RACK.filled }, (_, k) => kit.indicator([RACK.x - RACK.w / 2 + rackSlot * (k + 0.5), BED.h + 0.56, RACK.z], { size: 0.04 }));
  kit.inside("ramp cache", [RACK.x, BED.h + 0.75, RACK.z]);
  kit.inside("wipe strip", [-OPENING.w / 2 - 0.2, OPENING.y + OPENING.h + 0.3, OPENING.z]);
  kit.inside("Web Animations", [MOTOR.x, BED.h + MOTOR.h + 0.3, MOTOR.z]);

  let phase: "idle" | "cover" | "hold" | "reveal" | "mount" = "idle";
  let t = 0;
  let next = 0;
  let pending = false;
  const start = (): void => {
    phase = "cover";
    t = 0;
    motorLamp.pulse(1);
    cacheLamps[next % RACK.filled].pulse(1);
    next += 1;
  };
  kit.onArrive((flowId) => {
    if (flowId !== "transition") return;
    motorLamp.pulse(0.7);
    if (phase === "idle") start();
    else pending = true;
  });
  kit.animate((dt) => {
    t += dt;
    if (phase === "cover") {
      strip.position.x = -TRAVEL * (1 - snap(t / PHASE.cover));
      if (t >= PHASE.cover) [phase, t] = ["hold", 0];
    } else if (phase === "hold") {
      frameLamp.pulse(1);
      if (t >= PHASE.hold) [phase, t] = ["reveal", 0];
    } else if (phase === "reveal") {
      strip.position.x = TRAVEL * snap(t / PHASE.reveal);
      if (t >= PHASE.reveal) {
        [phase, t] = ["mount", 0];
        strip.position.x = -TRAVEL;
        strip.scale.y = 0.001;
      }
    } else if (phase === "mount") {
      strip.scale.y = Math.max(smooth(t / PHASE.mount), 0.001);
      if (t >= PHASE.mount) [phase, t] = ["idle", 0];
    } else if (pending || (shared.sweeping && t > 0.35)) {
      pending = false;
      start();
    }
  });
  return { top: OPENING.y + OPENING.h + OPENING.border };
}

export const halftoneShape: PieceShape = { kind: "custom", build };
