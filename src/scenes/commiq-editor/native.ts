
import { ExtrudeGeometry, Shape, type BufferGeometry } from "three";
import { ring } from "../../scene/kit";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, cylinderAt, frameXY, merge } from "./draw";

const BOARD = { w: 5.8, d: 2.0, h: 0.05, post: 0.12 };
const DECK = BOARD.post + BOARD.h;
const ROW_Z = -0.2;
const CHIP = { x: -1.95, l: 1.3, w: 0.62, h: 0.2, lift: 0.1, pins: 7, notch: 0.09 };
const VIEWS = { x: 0.15, w: 1.3, h: 0.6, border: 0.05, sheet: 0.03, count: 4, spacing: 0.26, base: 0.08 };
const DB = { x: 1.95, r: 0.44, core: 0.32, platter: 0.17, gap: 0.05, count: 3 };
const HEADER = { x: -0.95, z: -0.78, w: 0.5, h: 0.1, d: 0.16 };

function chipBody(): BufferGeometry {
  const { l, w, notch } = CHIP;
  const s = new Shape();
  s.moveTo(-l / 2, -w / 2);
  s.lineTo(l / 2, -w / 2);
  s.lineTo(l / 2, w / 2);
  s.lineTo(-l / 2, w / 2);
  s.lineTo(-l / 2, notch);
  s.absarc(-l / 2, 0, notch, Math.PI / 2, -Math.PI / 2, true);
  s.lineTo(-l / 2, -w / 2);
  const g = new ExtrudeGeometry(s, { depth: CHIP.h, bevelEnabled: false, curveSegments: 10 });
  g.rotateX(-Math.PI / 2);
  g.translate(CHIP.x, DECK + CHIP.lift, ROW_Z);
  return g;
}

function chipPins(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const pitch = (CHIP.l - 0.3) / (CHIP.pins - 1);
  const shoulder = DECK + CHIP.lift + 0.05;
  for (const side of [1, -1]) {
    for (let i = 0; i < CHIP.pins; i++) {
      const x = CHIP.x - CHIP.l / 2 + 0.15 + pitch * i;
      const z = ROW_Z + side * (CHIP.w / 2 + 0.045);
      parts.push(boxAt(0.06, 0.03, 0.09, x, shoulder, z));
      parts.push(boxAt(0.06, shoulder + 0.03 - DECK, 0.03, x, DECK, ROW_Z + side * (CHIP.w / 2 + 0.09)));
    }
  }
  return merge(parts);
}

function viewFrames(): BufferGeometry {
  const parts: BufferGeometry[] = [boxAt(VIEWS.w + 0.2, VIEWS.base, VIEWS.spacing * VIEWS.count + 0.12, VIEWS.x, DECK, ROW_Z)];
  for (let i = 0; i < VIEWS.count; i++) {
    const z = ROW_Z + (i - (VIEWS.count - 1) / 2) * VIEWS.spacing;
    parts.push(frameXY(VIEWS.w, VIEWS.h, VIEWS.border, VIEWS.sheet).translate(VIEWS.x, DECK + VIEWS.base + VIEWS.h / 2, z - VIEWS.sheet / 2));
  }
  return merge(parts);
}

function platters(): BufferGeometry {
  const parts: BufferGeometry[] = [cylinderAt(DB.core, (DB.platter + DB.gap) * DB.count, DB.x, DECK, ROW_Z, 48)];
  for (let i = 0; i < DB.count; i++) parts.push(cylinderAt(DB.r, DB.platter, DB.x, DECK + i * (DB.platter + DB.gap), ROW_Z, 56));
  return merge(parts);
}

function boardGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [boxAt(BOARD.w, BOARD.h, BOARD.d, 0, BOARD.post, 0)];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(cylinderAt(0.06, BOARD.post, sx * (BOARD.w / 2 - 0.14), 0, sz * (BOARD.d / 2 - 0.14), 14));
  return merge(parts);
}

function build(kit: Kit): CustomBuild {
  kit.solid(boardGeometry(), { tone: 0.2, castShadow: false });
  kit.solid(boxAt(HEADER.w, HEADER.h, HEADER.d, HEADER.x, DECK, HEADER.z), { tone: 0.12 });

  const y = DECK + 0.002;
  const busZ = -BOARD.d / 2 + 0.16;
  const traces = [-BOARD.w / 2 + 0.25, y, busZ, BOARD.w / 2 - 0.25, y, busZ];
  for (const [x, reach] of [[CHIP.x, ROW_Z - CHIP.w / 2 - 0.16], [VIEWS.x, ROW_Z - (VIEWS.spacing * VIEWS.count) / 2 - 0.08], [DB.x, ROW_Z - DB.r]] as const) {
    traces.push(x - 0.08, y, busZ, x - 0.08, y, reach, x + 0.08, y, busZ, x + 0.08, y, reach);
  }
  for (let i = 0; i < 6; i++) {
    const x = HEADER.x - HEADER.w / 2 + 0.07 + i * ((HEADER.w - 0.14) / 5);
    traces.push(x, DECK + HEADER.h + 0.002, HEADER.z - 0.03, x, DECK + HEADER.h + 0.002, HEADER.z + 0.03);
  }
  kit.lines(traces, { opacity: 0.4 });

  const chipTop = DECK + CHIP.lift + CHIP.h;
  kit.solid(chipBody(), { tone: 0.14 });
  kit.solid(chipPins(), { tone: 0.78, noEdges: true });
  const dot = ring(0.04, chipTop + 0.002, 16).map((v, i) => (i % 3 === 0 ? v + CHIP.x - CHIP.l / 2 + 0.2 : i % 3 === 2 ? v + ROW_Z + CHIP.w / 2 - 0.13 : v));
  kit.lines(dot, { opacity: 0.8 });

  kit.solid(viewFrames(), { tone: 0.62 });
  const dbTop = DECK + (DB.platter + DB.gap) * DB.count - DB.gap;
  kit.solid(platters(), { tone: 0.56 });
  kit.lines(ring(DB.r * 0.62, dbTop + 0.002, 40).map((v, i) => (i % 3 === 0 ? v + DB.x : i % 3 === 2 ? v + ROW_Z : v)), { opacity: 0.5 });

  const front = ROW_Z + (VIEWS.spacing * VIEWS.count) / 2 + 0.04;
  const lamps = [
    kit.indicator([CHIP.x + CHIP.l / 2 - 0.16, chipTop + 0.01, ROW_Z], { size: 0.065 }),
    kit.indicator([VIEWS.x + VIEWS.w / 2 + 0.02, DECK + VIEWS.base + 0.01, front], { size: 0.055 }),
    kit.indicator([DB.x, dbTop + 0.01, ROW_Z], { size: 0.065 }),
  ];
  kit.onArrive((flowId) => {
    if (flowId === "native-call") lamps[Math.floor(Math.random() * lamps.length)].pulse();
  });
  kit.onDepart((flowId) => {
    if (flowId === "pty") lamps[0].pulse(0.3);
  });

  kit.inside("node-pty", [CHIP.x, chipTop + 0.25, ROW_Z]);
  kit.inside("WebContentsView", [VIEWS.x, DECK + VIEWS.base + VIEWS.h + 0.2, ROW_Z]);
  kit.inside("better-sqlite3", [DB.x, dbTop + 0.25, ROW_Z]);
  return { top: DECK + VIEWS.base + VIEWS.h };
}

export const nativeShape: PieceShape = { kind: "custom", build };

export const FRONT_VIEW = {
  at: [VIEWS.x, DECK + VIEWS.base + VIEWS.h / 2, ROW_Z + ((VIEWS.count - 1) / 2) * VIEWS.spacing] as const,
  w: VIEWS.w,
  h: VIEWS.h,
};

export const NATIVE_INLET: Vec3 = [HEADER.x, DECK + HEADER.h + 0.02, HEADER.z];

export const NATIVE_PTY: Vec3 = [CHIP.x - CHIP.l / 2 - 0.02, DECK + CHIP.lift + CHIP.h / 2, ROW_Z];
