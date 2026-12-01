import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, merge } from "./draw";

const RAIL = { x0: -1.7, x1: 1.7, y: 1.3, r: 0.07 };
const SIGNALS = ["state", "build", "upgrade", "supernova", "collapse", "reset"];
const TAP = { w: 0.24, h: 0.3, d: 0.22 };
const POSTS = [-1.45, 1.45];
const TRAVEL = 6;

export const BUS_IN: Vec3 = [RAIL.x0 - 0.14, RAIL.y, 0];
export const BUS_OUT: Vec3 = [RAIL.x1 + 0.14, RAIL.y, 0];

function tapX(i: number): number {
  return RAIL.x0 + 0.42 + (i * (RAIL.x1 - RAIL.x0 - 0.84)) / (SIGNALS.length - 1);
}

function build(kit: Kit): CustomBuild {
  const length = RAIL.x1 - RAIL.x0;
  kit.solid(merge(POSTS.map((x) => boxAt(0.14, RAIL.y - 0.05, 0.14, x, 0, 0))), { tone: 0.5 });
  kit.solid(merge(POSTS.map((x) => boxAt(0.5, 0.06, 0.5, x, 0, 0))), { tone: 0.3 });
  kit.solid(cylinderAt(RAIL.r, length, 0, -length / 2, 0, 20).rotateZ(Math.PI / 2).translate(0, RAIL.y, 0), { tone: 0.75 });
  kit.solid(merge([-1, 1].map((s) => cylinderAt(0.13, 0.12, 0, -0.06, 0, 24).rotateZ(Math.PI / 2).translate(s * (length / 2 + 0.06), RAIL.y, 0))), { tone: 0.6 });
  kit.solid(merge(SIGNALS.map((_, i) => boxAt(TAP.w, TAP.h, TAP.d, tapX(i), RAIL.y - RAIL.r - TAP.h + 0.02, 0))), { tone: 0.62 });
  const lamps = SIGNALS.map((name, i) => {
    kit.inside(name, [tapX(i), RAIL.y - RAIL.r - TAP.h * 0.5, TAP.d / 2]);
    return kit.indicator([tapX(i), RAIL.y - RAIL.r - TAP.h * 0.55, TAP.d / 2 + 0.01], { size: 0.05 });
  });
  const runLamps = Array.from({ length: 9 }, (_, i) => kit.indicator([RAIL.x0 + (i / 8) * length, RAIL.y + RAIL.r + 0.02, 0], { size: 0.04 }));

  const runs: number[] = [];
  kit.onArrive((flowId) => {
    if (flowId !== "signals") return;
    const pick = Math.random() < 0.55 ? 0 : 1 + Math.floor(Math.random() * (SIGNALS.length - 1));
    lamps[pick].pulse(1);
    runs.push(0);
  });
  kit.animate((dt) => {
    for (let r = runs.length - 1; r >= 0; r--) {
      const before = Math.floor(runs[r]);
      runs[r] += dt * TRAVEL;
      const after = Math.min(Math.floor(runs[r]), runLamps.length - 1);
      for (let i = before; i <= after; i++) runLamps[i].pulse(0.7);
      if (runs[r] >= runLamps.length) runs.splice(r, 1);
    }
  });
  return { top: RAIL.y + 0.15 };
}

export const busShape: PieceShape = { kind: "custom", build };
