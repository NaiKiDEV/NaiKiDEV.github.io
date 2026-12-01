import { Group, type BufferGeometry } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt, circleXY, cylinderAt, merge, notchedPlate, type Lamp } from "./draw";

export const SHOWCASE_TURN = 0.32;
const BASE = { w: 3.0, h: 0.12, d: 1.5, z: -0.15 };
const BOARD = { w: 2.8, h: 1.9, t: 0.08, lean: -0.34, foot: 0.2, z: -0.15 };
const FACE = BOARD.t / 2;
const SPEC_DEPTH = 0.03;
const KNOB = { x: 1.25, z: 0.3, r: 0.13, h: 0.12 };

interface Specimen {
  x: number;
  y: number;
  w: number;
  h: number;
}

const TABS: Specimen[] = [0, 1, 2, 3].map((i) => ({ x: -1.05 + i * 0.5, y: 1.7, w: 0.42, h: 0.12 }));
const BUTTONS: Specimen[] = [
  { x: -1.0, y: 1.38, w: 0.5, h: 0.15 },
  { x: -0.42, y: 1.38, w: 0.46, h: 0.15 },
  { x: 0.12, y: 1.38, w: 0.5, h: 0.15 },
  { x: 0.55, y: 1.38, w: 0.24, h: 0.12 },
  { x: 0.98, y: 1.38, w: 0.48, h: 0.19 },
];
const PANELS: Specimen[] = [
  { x: -0.63, y: 1.02, w: 1.14, h: 0.34 },
  { x: 0.63, y: 1.02, w: 1.14, h: 0.34 },
];
const CARDS: Specimen[] = [0, 1, 2, 3].map((i) => ({ x: -0.97 + i * 0.64, y: 0.45, w: 0.54, h: 0.62 }));
const SPECIMENS = [...BUTTONS, ...PANELS, ...CARDS];

export const SHOWCASE_PORTS = {
  render: [BOARD.w / 2 + 0.05, 0.95, BOARD.z + 0.25] as Vec3,
};

function plates(items: readonly Specimen[], notch: number): BufferGeometry[] {
  return items.map((s) => notchedPlate(s.w, s.h, notch, SPEC_DEPTH).translate(s.x, s.y, FACE + SPEC_DEPTH / 2));
}

function cardDots(): number[] {
  const out: number[] = [];
  for (const c of CARDS) {
    const top = c.y + c.h / 2 - 0.06;
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 5; col++) {
        const r = 0.012 + 0.008 * ((row + col) % 3);
        out.push(...circleXY(c.x - 0.18 + col * 0.09, top - 0.05 - row * 0.07, r, FACE + SPEC_DEPTH + 0.003, 6));
      }
    }
  }
  return out;
}

function board(kit: Kit): Group {
  const postZ = BOARD.z + 1.4 * Math.sin(BOARD.lean) - BOARD.t;
  const postH = BOARD.foot + 1.4 * Math.cos(BOARD.lean) - BASE.h;
  kit.solid(
    merge([
      boxAt(BASE.w, BASE.h, BASE.d, 0, 0, BASE.z),
      boxAt(BOARD.w, 0.08, 0.2, 0, BASE.h, BOARD.z + 0.12),
      boxAt(0.06, postH, 0.06, -1.0, BASE.h, postZ),
      boxAt(0.06, postH, 0.06, 1.0, BASE.h, postZ),
    ]),
    { tone: 0.42 },
  );
  const holder = new Group();
  holder.position.set(0, BOARD.foot, BOARD.z);
  holder.rotation.x = BOARD.lean;
  kit.group.add(holder);
  holder.add(kit.solid(boxAt(BOARD.w, BOARD.h, BOARD.t, 0, 0, 0), { tone: 0.3 }));
  holder.add(kit.solid(merge([...plates(TABS, 0.03), ...plates(BUTTONS, 0.04), ...plates(PANELS, 0.06), ...plates(CARDS, 0.06)]), { tone: 0.7, edgeAngle: 40 }));
  holder.add(kit.lines(cardDots(), { opacity: 0.6 }));
  return holder;
}

function build(kit: Kit): CustomBuild {
  kit.group.rotation.y = SHOWCASE_TURN;
  const holder = board(kit);
  const knob = kit.solid(cylinderAt(KNOB.r, KNOB.h, 0, 0, 0, 28), { at: [KNOB.x, BASE.h, KNOB.z], tone: 0.76, edgeAngle: 40 });
  knob.add(kit.lines([0, KNOB.h + 0.003, 0, KNOB.r * 0.9, KNOB.h + 0.003, 0], { opacity: 0.9 }));
  const lamps: Lamp[] = SPECIMENS.map((s) => {
    const c = Math.cos(BOARD.lean);
    const sn = Math.sin(BOARD.lean);
    const y = s.y + s.h / 2 - 0.02;
    const z = FACE + SPEC_DEPTH + 0.03;
    return kit.indicator([s.x + s.w / 2 - 0.06, BOARD.foot + y * c - z * sn, BOARD.z + y * sn + z * c], { size: 0.04 });
  });
  kit.inside("components", [-1.45, BOARD.foot + 1.05, BOARD.z + 0.2]);
  kit.inside("playground", [KNOB.x, BASE.h + KNOB.h + 0.2, KNOB.z]);
  kit.inside("tokens", [TABS[0].x, BOARD.foot + 1.95, BOARD.z - 0.55]);
  let cursor = 0;
  let turn = 0;
  kit.onDepart((flowId) => {
    if (flowId !== "render") return;
    cursor = (cursor + 1) % lamps.length;
    lamps[cursor].pulse(1);
    turn += 0.7;
  });
  kit.animate((dt) => {
    knob.rotation.y += (turn - knob.rotation.y) * (1 - Math.exp(-dt * 4));
  });
  return { top: BOARD.foot + BOARD.h * Math.cos(BOARD.lean) };
}

export const showcaseShape: PieceShape = { kind: "custom", build };
