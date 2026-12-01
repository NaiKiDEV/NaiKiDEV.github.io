import { CylinderGeometry, Group, type Mesh } from "three";
import type { CustomBuild, Kit, PieceShape, Vec3 } from "../../scene/types";
import { approach, boxAt, hline, liveLines, merge, notchedPlate, polyXY, seeded, type Lamp } from "./draw";

const BASE = { w: 2.0, h: 0.1, d: 1.4 };
const BOARD = { w: 1.5, h: 1.7, t: 0.1, z: -0.3 };
const ITEM = { w: 1.0, h: 0.2, depth: 0.06, x: 0.14, top: 1.5, pitch: 0.3 };
const ENABLED = [true, true, false, true, true];
const CURSOR_X = -0.5;
const KEY = { x: -1.0, y: 1.1, w: 0.3, h: 0.3, d: 0.22 };
const ACTIONS = ["next", "next", "next", "next", "next", "previous", "previous", "last", "first", "next"] as const;
const BOX = { w: 1.7, h: 0.46, lean: -1.05, y: 0.32, z: 0.42 };
const CHARS = 22;
const SENTENCE_ENDS = new Set([9, 21]);
const CHAR_RATE = 11;

type Action = (typeof ACTIONS)[number];

export const LOGIC_PORTS = {
  actions: [KEY.x - KEY.w / 2 - 0.04, KEY.y, BOARD.z] as Vec3,
};

const FRONT = BOARD.z + BOARD.t / 2;
const itemY = (i: number): number => ITEM.top - i * ITEM.pitch;

function findEnabled(start: number, step: 1 | -1): number {
  const n = ENABLED.length;
  for (let offset = 0; offset < n; offset++) {
    const index = (((start + step * offset) % n) + n) % n;
    if (ENABLED[index]) return index;
  }
  return -1;
}

function reduce(active: number, action: Action): number {
  if (action === "next") return findEnabled(active + 1, 1);
  if (action === "previous") return findEnabled(active - 1, -1);
  if (action === "first") return findEnabled(0, 1);
  return findEnabled(ENABLED.length - 1, -1);
}

function keyGlyph(action: Action): number[] {
  const z = BOARD.z + KEY.d / 2 + 0.004;
  const [x, y, s] = [KEY.x, KEY.y, 0.07];
  const down = action === "next" || action === "last";
  const tip = down ? y - s : y + s;
  const tail = down ? y + s : y - s;
  const arrow = [...polyXY([x - s * 0.8, y + (down ? 0.01 : -0.01), x, tip, x + s * 0.8, y + (down ? 0.01 : -0.01)], z), x, tip, z, x, tail, z];
  const jump = action === "first" || action === "last" ? hline(x - s, x + s, down ? tip - 0.025 : tip + 0.025, z) : [];
  return [...arrow, ...jump];
}

function menu(kit: Kit): { items: Mesh[]; lamps: Lamp[]; cursor: Mesh } {
  kit.solid(merge([boxAt(BASE.w, BASE.h, BASE.d, 0, 0, 0), boxAt(BOARD.w, BOARD.h, BOARD.t, 0, BASE.h, BOARD.z)]), { tone: 0.5 });
  const shelf = KEY.y - KEY.h / 2 - 0.06;
  kit.solid(merge([boxAt(KEY.w + 0.08, 0.06, KEY.d, KEY.x, shelf, BOARD.z), boxAt(0.06, shelf - BASE.h, 0.06, KEY.x, BASE.h, BOARD.z)]), { tone: 0.4 });
  kit.solid(notchedPlate(KEY.w, KEY.h, 0.06, KEY.d).translate(KEY.x, KEY.y, BOARD.z), { tone: 0.78, edgeAngle: 40 });
  const items = ENABLED.map((enabled, i) => {
    const depth = enabled ? ITEM.depth : 0.02;
    return kit.solid(notchedPlate(ITEM.w, ITEM.h, 0.05, depth).translate(0, 0, depth / 2), { at: [ITEM.x, itemY(i), FRONT], tone: enabled ? 0.74 : 0.34, edgeAngle: 40 });
  });
  const hatch: number[] = [];
  const disabled = ENABLED.indexOf(false);
  for (let k = 0; k < 9; k++) {
    const x = ITEM.x - ITEM.w / 2 + 0.06 + k * 0.11;
    hatch.push(x, itemY(disabled) - 0.08, FRONT + 0.025, x + 0.08, itemY(disabled) + 0.08, FRONT + 0.025);
  }
  kit.lines(hatch, { opacity: 0.55 });
  const words: number[] = [];
  const rand = seeded(3);
  ENABLED.forEach((enabled, i) => {
    if (enabled) words.push(...hline(ITEM.x - ITEM.w / 2 + 0.1, ITEM.x - ITEM.w / 2 + 0.25 + rand() * 0.4, itemY(i), FRONT + ITEM.depth + 0.003));
  });
  kit.lines(words, { opacity: 0.7 });
  const lamps = ENABLED.map((_, i) => kit.indicator([ITEM.x + ITEM.w / 2 - 0.1, itemY(i), FRONT + ITEM.depth + 0.03], { size: 0.045 }));
  const cursor = kit.solid(new CylinderGeometry(0.1, 0.1, 0.07, 3).rotateX(Math.PI / 2).rotateZ(Math.PI / 2), { at: [CURSOR_X, itemY(0), FRONT + 0.05], tone: 0.86 });
  return { items, lamps, cursor };
}

function typewriter(kit: Kit): void {
  const holder = new Group();
  holder.position.set(0, BOX.y, BOX.z);
  holder.rotation.x = BOX.lean;
  kit.group.add(holder);
  holder.add(kit.solid(notchedPlate(BOX.w, BOX.h, 0.08, 0.05), { tone: 0.3 }));
  kit.solid(boxAt(0.08, BOX.y - BASE.h, 0.08, 0, BASE.h, BOX.z - 0.05), { tone: 0.5 });
  const rand = seeded(11);
  const marks: number[] = [];
  let x = -BOX.w / 2 + 0.14;
  let y = 0.08;
  for (let i = 0; i < CHARS; i++) {
    const w = 0.04 + rand() * 0.06;
    if (x + w > BOX.w / 2 - 0.14) {
      x = -BOX.w / 2 + 0.14;
      y -= 0.13;
    }
    marks.push(x, y, 0.028, x + w, y, 0.028);
    x += w + (SENTENCE_ENDS.has(i) ? 0.1 : 0.035);
  }
  const text = liveLines(kit, CHARS, 0.85);
  holder.add(text.object);
  let shown = 0;
  let wait = 0.5;
  kit.animate((dt) => {
    wait -= dt;
    if (wait > 0) return;
    if (shown >= CHARS) {
      shown = 0;
      wait = 0.6;
    } else {
      shown += 1;
      wait = SENTENCE_ENDS.has(shown - 1) ? 0.7 : 1 / CHAR_RATE;
    }
    text.set(marks.slice(0, shown * 6));
  });
  text.set([]);
  kit.inside("typewriter", [0, BOX.y + 0.3, BOX.z + 0.1]);
}

function build(kit: Kit): CustomBuild {
  const { items, lamps, cursor } = menu(kit);
  typewriter(kit);
  const key = liveLines(kit, 6, 0.9);
  key.set(keyGlyph("next"));
  kit.inside("menuReducer", [ITEM.x, BASE.h + BOARD.h + 0.12, BOARD.z]);
  const keyLamp = kit.indicator([KEY.x, KEY.y + KEY.h / 2 + 0.06, BOARD.z], { size: 0.05 });
  let active = 0;
  let step = 0;
  kit.onArrive((flowId) => {
    if (flowId !== "actions") return;
    const action = ACTIONS[step % ACTIONS.length];
    step += 1;
    key.set(keyGlyph(action));
    keyLamp.pulse(1);
    active = reduce(active, action);
    lamps[active].pulse(1);
  });
  kit.animate((dt) => {
    cursor.position.y = approach(cursor.position.y, itemY(active), dt * 3.5);
    items.forEach((item, i) => {
      item.position.z = approach(item.position.z, FRONT + (i === active ? 0.07 : 0), dt * 0.6);
    });
    lamps[active].pulse(0.55);
  });
  return { top: BASE.h + BOARD.h };
}

export const logicShape: PieceShape = { kind: "custom", build };
