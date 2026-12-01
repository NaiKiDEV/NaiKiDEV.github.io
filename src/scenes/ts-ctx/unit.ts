import { Group, type BufferGeometry } from "three";
import type { Kit, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, hookGeometry, merge, rectXZ, rodZ } from "./draw";
import { INLET_REACH, OUT_REACH, SIGNAL_Y, UNIT, UNIT_TOP } from "./layout";

export interface Lamp {
  pulse(strength?: number): void;
}

export interface Switch {
  open(): void;
  close(): void;
  readonly isOpen: boolean;
}

const BLADE = { length: 0.84, lift: 1.05, hinge: -0.4, pin: 0.2 };
const SWITCH_EASE = 9;

export const INLET: Vec3 = [0, SIGNAL_Y, -UNIT.d / 2 - INLET_REACH];

export const OUTLET: Vec3 = [0, SIGNAL_Y, UNIT.d / 2 + OUT_REACH];

const LAMP_AT: Vec3 = [0.66, UNIT.plinth + UNIT.h * 0.55, UNIT.d / 2 + 0.03];

function inlet(): BufferGeometry {
  const [x, y, z] = INLET;
  return merge([rodZ(0.03, z + 0.08, -UNIT.d / 2, x, y), hookGeometry(0.09, 0.022).translate(x, y, z + 0.04)]);
}

export function housing(kit: Kit): Lamp {
  const { w, h, d, plinth } = UNIT;
  kit.solid(merge([boxAt(w + 0.2, plinth, d + 0.2, 0, 0, 0), rodZ(0.09, d / 2, d / 2 + 0.03, LAMP_AT[0], LAMP_AT[1], 24)]), { tone: 0.26 });
  kit.solid(boxAt(w, h, d, 0, plinth, 0), { tone: 0.55 });
  kit.lines(rectXZ(-w / 2 + 0.08, -d / 2 + 0.08, w / 2 - 0.08, d / 2 - 0.08, UNIT_TOP + 0.002), { opacity: 0.4 });
  kit.solid(merge([inlet(), rodZ(0.04, d / 2, OUTLET[2] - 0.05, 0, SIGNAL_Y), rodZ(0.07, OUTLET[2] - 0.08, OUTLET[2], 0, SIGNAL_Y, 20)]), { tone: 0.7, edgeAngle: 50 });
  return kit.indicator(LAMP_AT, { size: 0.08 });
}

function switchFrame(x: number, z: number): ReturnType<typeof merge> {
  const y = UNIT_TOP;
  const post = (px: number, side: number) => boxAt(0.05, 0.19, 0.035, x + px, y + 0.05, z + side * 0.045);
  return merge([
    boxAt(1.0, 0.05, 0.34, x, y, z),
    post(BLADE.hinge, 1),
    post(BLADE.hinge, -1),
    post(BLADE.hinge + BLADE.length - 0.04, 1),
    post(BLADE.hinge + BLADE.length - 0.04, -1),
    rodZ(0.02, z - 0.08, z + 0.08, x + BLADE.hinge, y + BLADE.pin),
  ]);
}

export function knifeSwitch(kit: Kit, x: number, z: number, options: { locked?: boolean } = {}): Switch {
  kit.solid(switchFrame(x, z), { tone: 0.34 });
  const pivot = new Group();
  pivot.position.set(x + BLADE.hinge, UNIT_TOP + BLADE.pin, z);
  kit.group.add(pivot);
  pivot.add(kit.solid(merge([boxAt(BLADE.length, 0.024, 0.05, BLADE.length / 2, -0.012, 0), cylinderAt(0.036, 0.17, BLADE.length - 0.03, 0, 0, 16)]), { tone: 0.84 }));
  if (options.locked) {
    const bx = x + BLADE.hinge + BLADE.length * 0.55;
    kit.solid(merge([boxAt(0.05, 0.18, 0.05, bx, UNIT_TOP + 0.05, z + 0.13), boxAt(0.05, 0.18, 0.05, bx, UNIT_TOP + 0.05, z - 0.13), boxAt(0.09, 0.045, 0.34, bx, UNIT_TOP + 0.23, z)]), { tone: 0.24 });
  }
  let target = 0;
  kit.animate((dt) => {
    pivot.rotation.z += (target * BLADE.lift - pivot.rotation.z) * (1 - Math.exp(-dt * SWITCH_EASE));
  });
  return {
    open() {
      target = 1;
    },
    close() {
      target = 0;
    },
    get isOpen() {
      return target === 1;
    },
  };
}

export const SWITCH_INSIDE = (x: number, z: number): Vec3 => [x, UNIT_TOP + 0.3, z];
