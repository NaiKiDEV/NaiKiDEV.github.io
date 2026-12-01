import type { BufferGeometry } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, merge, rectXZ, rodZ } from "./draw";
import { SIGNAL_Y, UNIT_TOP } from "./layout";
import { knifeSwitch, SWITCH_INSIDE } from "./unit";

const BLOCK = { w: 1.7, d: 1.3, base: 0.1 };
const SWITCH_AT = { x: -0.28, z: -0.22 };
export const ROOT_FOOTPRINT = { w: 2.56, d: 2.56 };
export const ROOT_SLOT = { x: 0.42, z: 0.3, w: 0.62, d: 0.36 };
export const ROOT_OUT: Vec3 = [0, SIGNAL_Y, BLOCK.d / 2 + 0.32];

const LAMP: Vec3 = [-0.6, UNIT_TOP * 0.55, BLOCK.d / 2 + 0.03];

function slotFrame(): BufferGeometry {
  const { x, z, w, d } = ROOT_SLOT;
  const y = UNIT_TOP;
  return merge([boxAt(w + 0.08, 0.04, 0.04, x, y, z - d / 2), boxAt(w + 0.08, 0.04, 0.04, x, y, z + d / 2), boxAt(0.04, 0.04, d, x - w / 2, y, z), boxAt(0.04, 0.04, d, x + w / 2, y, z)]);
}

function body(kit: Kit): void {
  kit.solid(merge([cylinderAt(1.28, BLOCK.base, 0, 0, 0, 72), slotFrame(), rodZ(0.09, BLOCK.d / 2, BLOCK.d / 2 + 0.03, LAMP[0], LAMP[1], 24)]), { tone: 0.25 });
  kit.solid(boxAt(BLOCK.w, UNIT_TOP - BLOCK.base, BLOCK.d, 0, BLOCK.base, 0), { tone: 0.5 });
  kit.solid(
    merge([rodZ(0.045, BLOCK.d / 2, ROOT_OUT[2] - 0.06, 0, SIGNAL_Y), rodZ(0.08, ROOT_OUT[2] - 0.09, ROOT_OUT[2], 0, SIGNAL_Y, 20), boxAt(0.4, 0.26, 0.08, 0, SIGNAL_Y - 0.13, BLOCK.d / 2 + 0.04)]),
    { tone: 0.7, edgeAngle: 50 },
  );
}

function emptySlot(kit: Kit): void {
  const { x, z, w, d } = ROOT_SLOT;
  const y = UNIT_TOP;
  kit.lines(rectXZ(x - w / 2 + 0.06, z - d / 2 + 0.06, x + w / 2 - 0.06, z + d / 2 - 0.06, y + 0.003), { opacity: 0.45, dash: 0.04 });
}

function darkLamp(kit: Kit): void {
  kit.indicator(LAMP, { size: 0.08 });
}

function build(kit: Kit): CustomBuild {
  body(kit);
  knifeSwitch(kit, SWITCH_AT.x, SWITCH_AT.z, { locked: true });
  emptySlot(kit);
  darkLamp(kit);
  kit.inside("signal that never aborts", SWITCH_INSIDE(SWITCH_AT.x, SWITCH_AT.z));
  kit.inside("no values", [ROOT_SLOT.x, UNIT_TOP + 0.25, ROOT_SLOT.z]);
  return { top: UNIT_TOP + 0.3 };
}

export const rootShape: PieceShape = { kind: "custom", build };
