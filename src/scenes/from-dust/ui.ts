import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { approach, boxAt, circleXY, merge, rectXY } from "./draw";
import { YAW } from "./layout";
import { TIER_COUNT } from "./state";

const BOARD = { w: 3.1, h: 2.1, d: 0.1, y: 0.14 };
const FACE = BOARD.d / 2;
const CHAIN = { x: -1.02, y0: 0.4, y1: 1.62, w: 0.86, depth: 0.05 };
const READOUT = { x: -1.02, y: 1.72, w: 0.86, h: 0.34 };
const DOCK = { y: 0.28, w: 0.44, h: 0.15, gap: 0.08 };
const NOVA = { y: 0.62, w: 0.62, h: 0.18 };
const ROW_H = (CHAIN.y1 - CHAIN.y0) / TIER_COUNT;

export const UI_ACTIONS: Vec3 = [BOARD.w / 2 + 0.08, 1.05, 0.02];

function rowY(i: number): number {
  return CHAIN.y0 + ROW_H * (i + 0.5);
}

function chainRows() {
  const parts = [];
  for (let i = 0; i < TIER_COUNT; i++) parts.push(boxAt(CHAIN.w - 0.08, ROW_H * 0.62, CHAIN.depth, CHAIN.x + 0.02, rowY(i) - ROW_H * 0.31, FACE + CHAIN.depth / 2));
  return merge(parts);
}

function dockButtons() {
  const xs = [-1, 0, 1].map((k) => 0.55 + k * (DOCK.w + DOCK.gap));
  return merge([
    ...xs.map((x) => boxAt(DOCK.w, DOCK.h, 0.06, x, DOCK.y - DOCK.h / 2, FACE + 0.03)),
    boxAt(NOVA.w, NOVA.h, 0.08, 0.55, NOVA.y - NOVA.h / 2, FACE + 0.04),
  ]);
}

function canvasMarks(): number[] {
  const z = FACE + 0.003;
  const out: number[] = [];
  for (let r = 0.12; r < 0.75; r += 0.11) out.push(...circleXY(r, z, 40, 0.55, 1.28));
  out.push(...rectXY(CHAIN.x - CHAIN.w / 2, CHAIN.y0 - 0.06, CHAIN.x + CHAIN.w / 2, CHAIN.y1 + 0.04, z));
  return out;
}

function build(kit: Kit): CustomBuild {
  kit.group.rotation.y = YAW.ui ?? 0;
  kit.solid(merge([boxAt(BOARD.w + 0.3, 0.08, 0.8, 0, 0, 0), boxAt(0.2, BOARD.y, 0.2, -1.1, 0.06, -0.08), boxAt(0.2, BOARD.y, 0.2, 1.1, 0.06, -0.08)]), { tone: 0.28 });
  kit.solid(boxAt(BOARD.w, BOARD.h, BOARD.d, 0, BOARD.y, 0), { tone: 0.1 });
  kit.lines(canvasMarks(), { opacity: 0.3 });
  kit.solid(chainRows(), { tone: 0.66, edgeAngle: 50 });
  kit.solid(boxAt(READOUT.w, READOUT.h, 0.06, READOUT.x, READOUT.y - READOUT.h / 2, FACE + 0.03), { tone: 0.7 });
  kit.solid(dockButtons(), { tone: 0.62 });
  const cursor = kit.box([0.08, ROW_H * 0.7, 0.05], { tone: 0.95, at: [CHAIN.x + CHAIN.w / 2 - 0.07, rowY(0) - ROW_H * 0.35, FACE + 0.06] });
  const rowLamps = Array.from({ length: TIER_COUNT }, (_, i) => kit.indicator([CHAIN.x - CHAIN.w / 2 + 0.07, rowY(i), FACE + CHAIN.depth + 0.01], { size: 0.035 }));
  const novaLamp = kit.indicator([0.55, NOVA.y, FACE + 0.09], { size: 0.06 });

  kit.inside("resources", [READOUT.x, READOUT.y - READOUT.h / 2, FACE + 0.06]);
  kit.inside("the chain: ×1 ×10 ×100 max", [CHAIN.x, 1.0, FACE + 0.06]);
  kit.inside("synergy web", [0.55 - DOCK.w - DOCK.gap, DOCK.y, FACE + 0.06]);
  kit.inside("collapse", [0.55, DOCK.y, FACE + 0.06]);
  kit.inside("doctrines", [0.55 + DOCK.w + DOCK.gap, DOCK.y, FACE + 0.06]);
  kit.inside("supernova", [0.55, NOVA.y, FACE + 0.08]);

  let row = 0;
  let press = 0;
  kit.onDepart((flowId) => {
    if (flowId !== "actions") return;
    if (Math.random() < 0.15) {
      novaLamp.pulse(1);
      return;
    }
    row = Math.floor(Math.random() * 9);
    rowLamps[row].pulse(1);
    press = 1;
  });
  kit.animate((dt) => {
    press = approach(press, 0, 5, dt);
    const y = rowY(row) - ROW_H * 0.35;
    cursor.position.y = approach(cursor.position.y, y, 14, dt);
    cursor.position.z = FACE + 0.06 - press * 0.04;
  });
  return { top: BOARD.y + BOARD.h };
}

export const uiShape: PieceShape = { kind: "custom", build };
