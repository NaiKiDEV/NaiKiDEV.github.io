import { BoxGeometry } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { boxAt } from "../commiq/draw";

const SHEET = { w: 1.9, d: 2.5, t: 0.035 };
const BASE_SHEETS = 5;
const ENTRIES_PER_SHEET = 3;
const EDGE_EVERY = 3;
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

function buildStack(kit: Kit, entries: number): CustomBuild {
  const count = BASE_SHEETS + Math.ceil(entries / ENTRIES_PER_SHEET);
  for (let i = 0; i < count; i++) {
    const twist = sheetTwist(i);
    kit.solid(new BoxGeometry(SHEET.w, SHEET.t, SHEET.d).translate(0, SHEET.t / 2, 0).rotateY(twist).translate(0, i * SHEET.t, 0), {
      tone: i === count - 1 ? 0.86 : i % 2 === 0 ? 0.74 : 0.56,
      castShadow: i === count - 1,
      noEdges: (count - 1 - i) % EDGE_EVERY !== 0,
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

export function stackShape(entries: number): PieceShape {
  return { kind: "custom", build: (kit) => buildStack(kit, entries) };
}

export const cardShape: PieceShape = { kind: "custom", build: buildCard };
