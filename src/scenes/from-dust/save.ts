import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { approach, boxAt, merge, rectXZ } from "./draw";

const CABINET = { w: 1.5, h: 0.52, d: 1.0 };
const SLOT = { w: 1.04, d: 0.12, z: -0.12 };
const CARD = { w: 0.92, h: 0.66, t: 0.035 };
const RAIL = { w: 0.08, h: 0.5 };

export const SAVE_IN: Vec3 = [0, CABINET.h + CARD.h + 0.12, SLOT.z];
export const SAVE_OUT: Vec3 = [CABINET.w / 2 - 0.2, CABINET.h + 0.02, -CABINET.d / 2 + 0.12];

function build(kit: Kit): CustomBuild {
  kit.solid(boxAt(CABINET.w, CABINET.h, CABINET.d, 0, 0, 0), { tone: 0.32 });
  kit.solid(merge([-1, 1].map((s) => boxAt(RAIL.w, RAIL.h, SLOT.d + 0.1, s * (SLOT.w / 2 + RAIL.w / 2), CABINET.h, SLOT.z))), { tone: 0.6 });
  kit.lines(rectXZ(-SLOT.w / 2, SLOT.z - SLOT.d / 2, SLOT.w / 2, SLOT.z + SLOT.d / 2, CABINET.h + 0.003), { opacity: 0.8 });
  kit.lines(rectXZ(-CABINET.w / 2 + 0.12, 0.18, CABINET.w / 2 - 0.12, CABINET.d / 2 - 0.1, CABINET.h + 0.003), { opacity: 0.3 });
  kit.solid(merge([boxAt(CARD.w, CARD.h, CARD.t, -0.08, CABINET.h + 0.04, -0.36), boxAt(CARD.w, CARD.h, CARD.t, -0.16, CABINET.h + 0.02, -0.42)]), { tone: 0.5, glass: true });
  const card = kit.box([CARD.w, CARD.h, CARD.t], { tone: 0.86, at: [0, CABINET.h - 0.12, SLOT.z] });
  const lamp = kit.indicator([CABINET.w / 2 - 0.2, CABINET.h * 0.6, CABINET.d / 2 + 0.01], { size: 0.06 });

  kit.inside("from-dust-save-v4", [0, CABINET.h + CARD.h * 0.6, SLOT.z + CARD.t]);
  kit.inside("{ __dec } replacer", [-CABINET.w / 4, CABINET.h * 0.5, CABINET.d / 2]);
  kit.inside("onRehydrateStorage", [SAVE_OUT[0], SAVE_OUT[1], SAVE_OUT[2]]);

  const rest = CABINET.h - 0.12;
  let dip = 0;
  kit.onArrive((flowId) => {
    if (flowId !== "persist") return;
    dip = 1;
    lamp.pulse(0.6);
  });
  kit.onDepart((flowId) => {
    if (flowId === "rehydrate") lamp.pulse(1);
  });
  kit.animate((dt) => {
    dip = approach(dip, 0, 7, dt);
    card.position.y = rest - dip * 0.22;
  });
  return { top: CABINET.h + CARD.h };
}

export const saveShape: PieceShape = { kind: "custom", build };
