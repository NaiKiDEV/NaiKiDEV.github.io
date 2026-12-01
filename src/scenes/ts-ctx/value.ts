import { Group } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, keyGeometry, merge, rectXZ, rodX, rodZ, smooth } from "./draw";
import { SIGNAL_Y } from "./layout";
import { signals } from "./state";

const ROD = { r: 0.05, z0: -1.15, z1: 0.85 };
const CROSS = { x: 0.85, knob: 0.07 };
const COLLAR = { r: 0.16, z0: -0.78, z1: -0.12 };
const TRAY = { z: -0.45, w: 1.0, d: 0.66, y: SIGNAL_Y + 0.15, t: 0.05 };
const TRAY_TOP = TRAY.y + TRAY.t;
const BASE = { w: 1.95, d: 2.2 };
export const VALUE_FOOTPRINT = BASE;
export const KEY_TEETH = [0.05, 0.025, 0.06, 0.035] as const;
const KEY_AT: Vec3 = [-0.36, TRAY_TOP, TRAY.z - 0.02];
const BLOCK_AT: Vec3 = [0.3, TRAY_TOP, TRAY.z];
const LIFT = 0.18;

export const VALUE_IN: Vec3 = [0, SIGNAL_Y, ROD.z0];
export const VALUE_RIGHT: Vec3 = [CROSS.x + 0.02, SIGNAL_Y, ROD.z1];
export const VALUE_LEFT: Vec3 = [-CROSS.x - 0.02, SIGNAL_Y, ROD.z1];
export const VALUE_LOOKUP: Vec3 = [BLOCK_AT[0], TRAY_TOP + 0.3, BLOCK_AT[2]];

function frame(kit: Kit): void {
  const support = (z: number) => boxAt(0.3, SIGNAL_Y - ROD.r - 0.08, 0.14, 0, 0.08, z);
  kit.solid(merge([boxAt(BASE.w, 0.08, BASE.d, 0, 0, 0), support(-0.98), support(0.25), boxAt(0.14, SIGNAL_Y - ROD.r - 0.08, 0.14, -CROSS.x + 0.12, 0.08, ROD.z1), boxAt(0.14, SIGNAL_Y - ROD.r - 0.08, 0.14, CROSS.x - 0.12, 0.08, ROD.z1)]), { tone: 0.3 });
  kit.solid(
    merge([
      rodZ(ROD.r, ROD.z0, ROD.z1, 0, SIGNAL_Y),
      rodX(ROD.r, -CROSS.x + 0.05, CROSS.x - 0.05, SIGNAL_Y, ROD.z1),
      rodX(CROSS.knob, -CROSS.x - 0.02, -CROSS.x + 0.07, SIGNAL_Y, ROD.z1, 20),
      rodX(CROSS.knob, CROSS.x - 0.07, CROSS.x + 0.02, SIGNAL_Y, ROD.z1, 20),
    ]),
    { tone: 0.78, edgeAngle: 50 },
  );
}

function carrier(kit: Kit): void {
  kit.solid(merge([rodZ(COLLAR.r, COLLAR.z0, COLLAR.z1, 0, SIGNAL_Y, 32), boxAt(0.08, TRAY.y - SIGNAL_Y, 0.08, 0, SIGNAL_Y, TRAY.z), boxAt(TRAY.w, TRAY.t, TRAY.d, 0, TRAY.y, TRAY.z)]), { tone: 0.64 });
  kit.lines(rectXZ(-TRAY.w / 2 + 0.05, TRAY.z - TRAY.d / 2 + 0.05, TRAY.w / 2 - 0.05, TRAY.z + TRAY.d / 2 - 0.05, TRAY_TOP + 0.002), { opacity: 0.45 });
}

function payload(kit: Kit): Group {
  const key = new Group();
  key.position.set(...KEY_AT);
  kit.group.add(key);
  key.add(kit.solid(keyGeometry(KEY_TEETH), { tone: 0.9, edgeAngle: 40 }));
  const [bx, by, bz] = BLOCK_AT;
  kit.solid(boxAt(0.22, 0.2, 0.22, bx, by, bz), { tone: 0.8 });
  const face = bz + 0.111;
  kit.lines([bx - 0.07, by + 0.14, face, bx + 0.07, by + 0.14, face, bx - 0.07, by + 0.08, face, bx + 0.03, by + 0.08, face], { opacity: 0.7 });
  return key;
}

function build(kit: Kit): CustomBuild {
  frame(kit);
  carrier(kit);
  const key = payload(kit);
  const lamp = kit.indicator([0.3, TRAY_TOP + 0.01, TRAY.z + 0.26], { size: 0.06 });
  let seen = signals.valueHits;
  let since = 10;
  const hit = (): void => {
    since = 0;
    lamp.pulse(1);
  };
  kit.onArrive((flowId) => {
    if (flowId === "lookup") hit();
  });
  kit.animate((dt) => {
    if (signals.valueHits !== seen) {
      seen = signals.valueHits;
      hit();
    }
    since += dt;
    const up = since < 0.35 ? smooth(since / 0.35) : 1 - smooth((since - 0.9) / 0.5);
    key.position.y = KEY_AT[1] + LIFT * up;
  });
  kit.inside("requestId key", [KEY_AT[0] + 0.15, TRAY_TOP + 0.34, KEY_AT[2]]);
  kit.inside("value", [BLOCK_AT[0], TRAY_TOP + 0.4, BLOCK_AT[2]]);
  kit.inside("parent's signal", [0, SIGNAL_Y + 0.12, 0.45]);
  return { top: TRAY_TOP + 0.3 };
}

export const valueShape: PieceShape = { kind: "custom", build };
