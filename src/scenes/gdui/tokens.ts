import type { Mesh } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, circleY, cylinderAt, merge, seeded, type Lamp } from "./draw";

const TRAY = { w: 2.2, h: 0.16, d: 1.6 };
const POT = { r: 0.17, h: 0.3, ink: 0.135, pitchX: 0.5, pitchZ: 0.45 };
const INK_TONES = [
  [0.08, 0.2, 0.92, 0.55],
  [0.42, 0.5, 0.36, 0.72],
  [0.3, 0.62, 0.24, 0.8],
];
const ROW_NAMES = ["colour", "type, notch", "motion, layers"];
const BRIDGE = { x: -1.36, w: 0.34, h: 0.42, d: 0.9 };
const INK_TOP = TRAY.h + POT.h - 0.05;
const DIP = 0.12;

export const TOKENS_PORTS = {
  vars: [TRAY.w / 2 + 0.05, 0.42, 0.25] as Vec3,
  ink: [0.75, 0.5, -TRAY.d / 2 - 0.05] as Vec3,
};

interface Well {
  ink: Mesh;
  lamp: Lamp;
  level: number;
}

function potAt(row: number, col: number): [number, number] {
  return [(col - 1.5) * POT.pitchX, (row - 1) * POT.pitchZ];
}

function trayAndBridge(kit: Kit): void {
  kit.solid(merge([boxAt(TRAY.w, TRAY.h, TRAY.d, 0, 0, 0), boxAt(BRIDGE.w, BRIDGE.h, BRIDGE.d, BRIDGE.x, 0, 0)]), { tone: 0.42 });
  kit.solid(merge([0, 1, 2, 3].map((i) => cylinderAt(0.05, 0.12, BRIDGE.x, BRIDGE.h, -0.3 + i * 0.2, 12))), { tone: 0.7, edgeAngle: 40 });
  const rim: number[] = [];
  const [x0, x1, z0, z1] = [-TRAY.w / 2 + 0.08, TRAY.w / 2 - 0.08, -TRAY.d / 2 + 0.08, TRAY.d / 2 - 0.08];
  const y = TRAY.h + 0.002;
  rim.push(x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0);
  for (let r = 0; r < 2; r++) {
    const z = (r - 0.5) * POT.pitchZ;
    rim.push(x0 + 0.06, y, z, x1 - 0.06, y, z);
  }
  kit.lines(rim, { opacity: 0.45 });
}

function wells(kit: Kit): Well[] {
  const bodies = [];
  const out: Well[] = [];
  const rings: number[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      const [x, z] = potAt(row, col);
      bodies.push(cylinderAt(POT.r, POT.h, x, TRAY.h, z, 28));
      rings.push(...circleY(x, TRAY.h + POT.h + 0.003, z, POT.ink, 20));
      const ink = kit.cylinder(POT.ink, 0.04, { at: [x, INK_TOP, z], tone: INK_TONES[row][col], noEdges: true, segments: 24 });
      const lamp = kit.indicator([x, TRAY.h + POT.h + 0.06, z + POT.r * 0.7], { size: 0.045 });
      out.push({ ink, lamp, level: 0 });
    }
    const [, z] = potAt(row, 0);
    kit.inside(ROW_NAMES[row], [-TRAY.w / 2 + 0.05, TRAY.h + POT.h, z]);
  }
  kit.solid(merge(bodies), { tone: 0.66, edgeAngle: 40 });
  kit.lines(rings, { opacity: 0.6 });
  return out;
}

function build(kit: Kit): CustomBuild {
  trayAndBridge(kit);
  const pots = wells(kit);
  kit.inside("Tailwind bridge", [BRIDGE.x, BRIDGE.h + 0.1, 0]);
  const rand = seeded(5);
  const draw = (well: Well): void => {
    well.level = 1;
    well.lamp.pulse(1);
  };
  kit.onDepart((flowId) => {
    if (flowId === "vars") draw(pots[Math.floor(rand() * 8)]);
    if (flowId === "ink") draw(pots[rand() < 0.5 ? 0 : 3]);
  });
  kit.animate((dt) => {
    for (const well of pots) {
      if (well.level <= 0) continue;
      well.level = Math.max(well.level - dt * 1.4, 0);
      well.ink.position.y = INK_TOP - DIP * Math.sin(well.level * Math.PI);
    }
  });
  return { top: TRAY.h + POT.h };
}

export const tokensShape: PieceShape = { kind: "custom", build };
