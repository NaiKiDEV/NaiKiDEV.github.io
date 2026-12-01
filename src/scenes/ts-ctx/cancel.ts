import { Group } from "three";
import type { CustomBuild, Kit, PieceShape } from "../../scene/types";
import { circleXZ, cylinderAt, merge } from "./draw";
import { UNIT_TOP } from "./layout";
import { housing, knifeSwitch, SWITCH_INSIDE } from "./unit";

const SWITCH_AT = { x: -0.45, z: -0.05 };
const BUTTON = { x: 0.52, z: 0.0, collar: 0.32, cap: 0.24, travel: 0.08 };
const RESET_AFTER = 1.3;

function button(kit: Kit): Group {
  kit.solid(cylinderAt(BUTTON.collar, 0.1, BUTTON.x, UNIT_TOP, BUTTON.z, 40), { tone: 0.3 });
  kit.lines(circleXZ(BUTTON.x, UNIT_TOP + 0.102, BUTTON.z, BUTTON.collar * 0.84, 40), { opacity: 0.5 });
  const plunger = new Group();
  plunger.position.set(BUTTON.x, UNIT_TOP + 0.1, BUTTON.z);
  kit.group.add(plunger);
  plunger.add(kit.solid(merge([cylinderAt(0.1, 0.14, 0, 0, 0, 20), cylinderAt(BUTTON.cap, 0.1, 0, 0.14, 0, 40)]), { tone: 0.86, edgeAngle: 40 }));
  return plunger;
}

function build(kit: Kit): CustomBuild {
  const lamp = housing(kit);
  const unit = knifeSwitch(kit, SWITCH_AT.x, SWITCH_AT.z);
  const plunger = button(kit);
  let now = 0;
  let pressedAt = -10;
  kit.animate((dt, time) => {
    now = time;
    const since = time - pressedAt;
    const depth = since < 0.25 ? 1 : Math.max(0, 1 - (since - 0.25) * 4);
    plunger.position.y = UNIT_TOP + 0.1 - BUTTON.travel * depth;
    if (unit.isOpen && since > RESET_AFTER) unit.close();
  });
  kit.onDepart((flowId) => {
    if (flowId !== "manual") return;
    pressedAt = now;
    unit.open();
    lamp.pulse(1);
  });
  kit.inside("AbortController", SWITCH_INSIDE(SWITCH_AT.x, SWITCH_AT.z));
  kit.inside("cancel()", [BUTTON.x, UNIT_TOP + 0.4, BUTTON.z]);
  kit.inside("parent listener", [0, 0.6, -1.15]);
  return { top: UNIT_TOP + 0.3 };
}

export const cancelShape: PieceShape = { kind: "custom", build };
