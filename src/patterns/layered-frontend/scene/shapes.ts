import { BoxGeometry } from "three";
import { rectOutline } from "../../../scene/kit";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../../scene/types";
import { boxAt, merge, rectXY } from "../../../scenes/commiq/draw";
import { PLATE } from "./layout";

const SUPPORT_DASH = 0.2;
const PORT = { w: 1.0, h: 0.62, bar: 0.08, d: 0.1 };
const SCREEN = { w: 1.7, h: 1.05, t: 0.07, lean: -0.16 };
const SIDE_SCREEN = { w: 1.05, h: 0.72 };
const BASE = { w: 2.7, h: 0.06, d: 0.8 };

export const PLATE_LABEL: Vec3 = [-PLATE.w / 2, PLATE.t / 2, PLATE.d / 2];
export const PORT_LABEL: Vec3 = [PORT.w / 2 + 0.1, PORT.h / 2, 0];

export function plateShape(height: number): PieceShape {
  return {
    kind: "custom",
    build(kit: Kit): CustomBuild {
      const { w, d, t } = PLATE;
      kit.box([w, t, d], { tone: 0.24 });
      kit.lines(rectOutline(0, t + 0.003, 0, w - 0.5, d - 0.5), { opacity: 0.22 });
      const drops: number[] = [];
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        drops.push((sx * w) / 2, 0, (sz * d) / 2, (sx * w) / 2, -height, (sz * d) / 2);
      }
      kit.lines(drops, { opacity: 0.28, dash: SUPPORT_DASH });
      return { top: t };
    },
  };
}

function block(kit: Kit, size: Vec3, tone: number, inset = 0.72): number {
  const [w, h, d] = size;
  kit.box(size, { tone });
  kit.lines(rectOutline(0, h + 0.003, 0, w * inset, d * inset), { opacity: 0.5 });
  return h;
}

function buildViews(kit: Kit): CustomBuild {
  kit.box([BASE.w, BASE.h, BASE.d], { tone: 0.3 });
  const main = kit.box([SCREEN.w, SCREEN.h, SCREEN.t], { tone: 0.78, at: [-0.45, BASE.h, -0.05], rotate: [SCREEN.lean, 0, 0] });
  const face = SCREEN.t / 2 + 0.004;
  const ui = kit.lines(
    [
      ...rectXY(-0.7, 0.16, -0.1, 0.42, face),
      ...rectXY(0.05, 0.16, 0.7, 0.3, face),
      -0.7, 0.8, face, 0.2, 0.8, face,
      -0.7, 0.64, face, 0.45, 0.64, face,
    ],
    { opacity: 0.6 },
  );
  ui.position.copy(main.position);
  ui.rotation.copy(main.rotation);
  kit.box([SIDE_SCREEN.w, SIDE_SCREEN.h, SCREEN.t], { tone: 0.64, at: [0.85, BASE.h, 0.2], rotate: [SCREEN.lean, -0.35, 0] });
  return { top: BASE.h + SCREEN.h };
}

export const viewsShape: PieceShape = { kind: "custom", build: buildViews };

export const hookShape: PieceShape = {
  kind: "custom",
  build(kit) {
    const h = block(kit, [1.3, 0.5, 0.9], 0.5);
    kit.box([0.55, 0.12, 0.42], { tone: 0.86, at: [0.2, h, 0] });
    return { top: h + 0.12 };
  },
};

const SHEET = { w: 1.7, d: 1.1, t: 0.07 };
const SHEET_TWIST = [0.05, -0.04, 0.02];

export const rulesShape: PieceShape = {
  kind: "custom",
  build(kit) {
    SHEET_TWIST.forEach((twist, i) => {
      const last = i === SHEET_TWIST.length - 1;
      const geometry = new BoxGeometry(SHEET.w, SHEET.t, SHEET.d).translate(0, SHEET.t / 2 + i * SHEET.t, 0).rotateY(twist);
      kit.solid(geometry, { tone: last ? 0.86 : 0.66, castShadow: last });
    });
    const y = SHEET.t * SHEET_TWIST.length + 0.004;
    const ruled: number[] = [];
    for (let i = 0; i < 5; i++) {
      const z = -0.36 + i * 0.17;
      ruled.push(-0.65, y, z, i % 2 === 0 ? 0.55 : 0.2, y, z);
    }
    kit.lines(ruled, { opacity: 0.5 });
    return { top: SHEET.t * SHEET_TWIST.length };
  },
};

export const useCaseShape: PieceShape = {
  kind: "custom",
  build(kit) {
    const h = block(kit, [1.4, 0.6, 1.0], 0.56, 0.6);
    kit.box([0.5, 0.08, 0.36], { tone: 0.3, at: [0, h, 0] });
    return { top: h + 0.08 };
  },
};

const TRAY = { w: 1.3, d: 0.96, h: 0.28, wall: 0.07, floor: 0.06 };
const TRAY_ITEMS: readonly { at: Vec3; size: Vec3; tone: number }[] = [
  { at: [-0.27, TRAY.floor, -0.1], size: [0.38, 0.22, 0.32], tone: 0.84 },
  { at: [0.2, TRAY.floor, 0.08], size: [0.34, 0.16, 0.4], tone: 0.7 },
  { at: [-0.24, TRAY.floor + 0.22, -0.08], size: [0.26, 0.11, 0.24], tone: 0.92 },
];

export const stateShape: PieceShape = {
  kind: "custom",
  build(kit) {
    const { w, d, h, wall, floor } = TRAY;
    kit.solid(
      merge([
        boxAt(w, floor, d, 0, 0, 0),
        boxAt(w, h, wall, 0, 0, -d / 2 + wall / 2),
        boxAt(w, h, wall, 0, 0, d / 2 - wall / 2),
        boxAt(wall, h, d - wall * 2, -w / 2 + wall / 2, 0, 0),
        boxAt(wall, h, d - wall * 2, w / 2 - wall / 2, 0, 0),
      ]),
      { tone: 0.6 },
    );
    for (const item of TRAY_ITEMS) kit.box(item.size, { tone: item.tone, at: item.at });
    return { top: h };
  },
};

export const portShape: PieceShape = {
  kind: "custom",
  build(kit) {
    const { w, h, bar, d } = PORT;
    kit.solid(
      merge([
        boxAt(w, bar, d, 0, 0, 0),
        boxAt(w, bar, d, 0, h - bar, 0),
        boxAt(bar, h, d, -w / 2 + bar / 2, 0, 0),
        boxAt(bar, h, d, w / 2 - bar / 2, 0, 0),
      ]),
      { tone: 0.82 },
    );
    kit.lines(rectXY(-w / 2 + bar + 0.06, bar + 0.06, w / 2 - bar - 0.06, h - bar - 0.06, 0), { opacity: 0.55, dash: 0.08 });
    return { top: h };
  },
};

export const apiShape: PieceShape = {
  kind: "custom",
  build(kit) {
    return { top: block(kit, [1.4, 0.55, 1.0], 0.5) };
  },
};

export const httpShape: PieceShape = {
  kind: "custom",
  build(kit) {
    const h = block(kit, [1.0, 0.4, 0.8], 0.42);
    kit.cylinder(0.12, 0.25, { at: [0, h, 0.15], segments: 20, tone: 0.7 });
    return { top: h + 0.25 };
  },
};

const SERVER = { w: 1.7, h: 1.0, d: 1.3 };

export const SERVER_LABEL: Vec3 = [-SERVER.w / 2, SERVER.h / 2, SERVER.d / 2];

export const serverShape: PieceShape = {
  kind: "custom",
  build(kit) {
    const { w, h, d } = SERVER;
    kit.box([w, h, d], { tone: 0.34 });
    const slots: number[] = [];
    for (let i = 0; i < 4; i++) {
      const y = 0.2 + i * 0.2;
      slots.push(-w / 2 + 0.18, y, d / 2 + 0.003, w / 2 - 0.5, y, d / 2 + 0.003);
    }
    kit.lines(slots, { opacity: 0.45 });
    return { top: h };
  },
};
