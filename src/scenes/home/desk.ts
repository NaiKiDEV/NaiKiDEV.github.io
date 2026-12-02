import { BoxGeometry } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt } from "../commiq/draw";

const SHEET = { w: 1.9, d: 2.5, t: 0.035 };
const BASE_SHEETS = 5;
const RULES = 9;
const CARD = { w: 2.2, h: 1.4, t: 0.06, lean: 0.72 };
const STAND = { w: 2.5, d: 0.6, h: 0.18 };
const LABEL_GAP = 0.45;

export const STACK_LABEL: Vec3 = [-SHEET.w / 2, 0.02, SHEET.d / 2 + LABEL_GAP];
export const CARD_LABEL: Vec3 = [-STAND.w / 2, 0.02, STAND.d / 2 + LABEL_GAP];

function sheetTwist(i: number): number {
  return Math.sin(i * 2.4) * 0.07;
}

function ruled(top: number, twist: number): number[] {
  const cos = Math.cos(twist);
  const sin = Math.sin(twist);
  const rotate = (x: number, z: number): [number, number] => [x * cos + z * sin, -x * sin + z * cos];
  const lines: number[] = [];
  for (let i = 0; i < RULES; i++) {
    const z = -SHEET.d / 2 + 0.5 + i * 0.2;
    const x1 = i === 0 ? 0.1 : i % 4 === 3 ? 0.35 : 0.65;
    const [ax, az] = rotate(-SHEET.w / 2 + 0.3, z);
    const [bx, bz] = rotate(x1, z);
    lines.push(ax, top + 0.004, az, bx, top + 0.004, bz);
  }
  return lines;
}

function buildStack(kit: Kit, posts: number): CustomBuild {
  const count = BASE_SHEETS + posts;
  for (let i = 0; i < count; i++) {
    const twist = sheetTwist(i);
    kit.solid(new BoxGeometry(SHEET.w, SHEET.t, SHEET.d).translate(0, SHEET.t / 2, 0).rotateY(twist).translate(0, i * SHEET.t, 0), {
      tone: i === count - 1 ? 0.86 : 0.7,
      castShadow: i === count - 1,
    });
  }
  const top = count * SHEET.t;
  kit.lines(ruled(top, sheetTwist(count - 1)), { opacity: 0.5 });
  return { top };
}

function buildCard(kit: Kit): CustomBuild {
  kit.solid(boxAt(STAND.w, STAND.h, STAND.d, 0, 0, 0), { tone: 0.36 });
  const card = kit.box([CARD.w, CARD.h, CARD.t], { tone: 0.84, rotate: [-CARD.lean, 0, 0], at: [0, STAND.h * 0.6, 0.02] });
  const lines = kit.lines(
    [
      -CARD.w / 2 + 0.22, 0.82, 0, -CARD.w / 2 + 1.25, 0.82, 0,
      -CARD.w / 2 + 0.22, 0.6, 0, -CARD.w / 2 + 0.95, 0.6, 0,
      -CARD.w / 2 + 0.22, 0.38, 0, -CARD.w / 2 + 1.1, 0.38, 0,
    ],
    { opacity: 0.55 },
  );
  lines.position.copy(card.position);
  lines.rotation.copy(card.rotation);
  lines.translateZ(CARD.t / 2 + 0.004);
  return { top: STAND.h * 0.6 + CARD.h * Math.cos(CARD.lean) };
}

export function stackShape(posts: number): PieceShape {
  return { kind: "custom", build: (kit) => buildStack(kit, posts) };
}

export const cardShape: PieceShape = { kind: "custom", build: buildCard };

const SEALED = { w: 4.2, d: 3.0, h: 0.95, plinth: 0.08 };
const SEALED_BLOCKS: readonly [number, number, number, number][] = [
  [-1.1, -0.6, 0.9, 0.5],
  [0.4, -0.6, 1.1, 0.75],
  [-1.1, 0.6, 0.9, 0.4],
  [0.4, 0.6, 1.1, 0.55],
];

function buildSealed(kit: Kit): CustomBuild {
  kit.solid(boxAt(SEALED.w, SEALED.plinth, SEALED.d, 0, 0, 0), { tone: 0.2 });
  for (const [x, z, w, h] of SEALED_BLOCKS) kit.solid(boxAt(w, h, 0.7, x, SEALED.plinth, z), { tone: 0.42, noEdges: true, castShadow: false });
  kit.solid(boxAt(SEALED.w - 0.3, SEALED.h, SEALED.d - 0.3, 0, SEALED.plinth, 0), { glass: true, tone: 0.75, noEdges: true });
  const x0 = -(SEALED.w - 0.3) / 2;
  const x1 = -x0;
  const z0 = -(SEALED.d - 0.3) / 2;
  const z1 = -z0;
  const y0 = SEALED.plinth;
  const y1 = SEALED.plinth + SEALED.h;
  const corners: [number, number][] = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const ring = (y: number): number[] => corners.flatMap(([x, z], i) => [x, y, z, corners[(i + 1) % 4][0], y, corners[(i + 1) % 4][1]]);
  kit.lines([...ring(y0), ...ring(y1), ...corners.flatMap(([x, z]) => [x, y0, z, x, y1, z])], { opacity: 0.75, dash: 0.14 });
  return { top: y1 };
}

export const sealedShape: PieceShape = { kind: "custom", build: buildSealed };
export const SEALED_LABEL: Vec3 = [-SEALED.w / 2 + 0.1, 0.02, SEALED.d / 2 + LABEL_GAP];

const LAYERS = { w: 2.6, d: 1.5, t: 0.08, rise: 0.42, step: 0.55, count: 3 };

function buildLayers(kit: Kit): CustomBuild {
  const { w, d, t, rise, step, count } = LAYERS;
  const drops: number[] = [];
  for (let i = 0; i < count; i++) {
    const y = rise * (i + 1);
    const z = (count - 1) * (step / 2) - i * step;
    kit.solid(boxAt(w, t, d, 0, y, z), { tone: i === count - 1 ? 0.82 : 0.6 });
    kit.solid(boxAt(0.5, 0.16, 0.4, -0.55 + i * 0.5, y + t, z + 0.15), { tone: 0.4, castShadow: false });
    for (const [sx, sz] of [[-1, 1], [1, 1]] as const) drops.push((sx * w) / 2, 0, z + (sz * d) / 2, (sx * w) / 2, y, z + (sz * d) / 2);
  }
  kit.lines(drops, { opacity: 0.35, dash: 0.12 });
  return { top: rise * count + t };
}

export const layersShape: PieceShape = { kind: "custom", build: buildLayers };
export const LAYERS_LABEL: Vec3 = [-LAYERS.w / 2, 0.02, LAYERS.d / 2 + LAYERS.step + LABEL_GAP];
