
import { BoxGeometry, BufferAttribute, CylinderGeometry, ExtrudeGeometry, Group, Shape } from "three";
import type { CustomBuild, Kit, PieceShape } from "../../scene/types";
import { merge } from "./draw";

const W = 2.6;
const FRONT = { z: 0.65, y: 0.14 };
const BACK = { z: -0.55, y: 1.18 };
const DEPTH_BACK = -0.65;
const SLOPE = Math.atan2(BACK.y - FRONT.y, FRONT.z - BACK.z);
const FACE = Math.hypot(BACK.y - FRONT.y, FRONT.z - BACK.z);
const SCREEN = { w: W - 0.3, h: FACE - 0.24 };
const MARGIN = 0.11;
const PITCH = 0.1;
const ROWS = Math.floor((SCREEN.h - MARGIN * 2) / PITCH) + 1;
const CHUNK = 0.085;
const CAPACITY = 360; 
export const XTERM_SOCKET = [W / 2 + 0.14, 0.32, 0.12] as const;

interface Row {
  words: number[];
  length: number;
  prompt: boolean;
}

function wedge(): ExtrudeGeometry {
  const s = new Shape();
  s.moveTo(-FRONT.z, 0);
  s.lineTo(-FRONT.z, FRONT.y);
  s.lineTo(-BACK.z, BACK.y);
  s.lineTo(-DEPTH_BACK, BACK.y);
  s.lineTo(-DEPTH_BACK, 0);
  s.lineTo(-FRONT.z, 0);
  const g = new ExtrudeGeometry(s, { depth: W, bevelEnabled: false });
  g.rotateY(Math.PI / 2);
  g.translate(-W / 2, 0, 0);
  return g;
}

function makeRow(rand: () => number, width: number): Row {
  const prompt = rand() < 0.18;
  const length = width * (prompt ? 0.2 + rand() * 0.3 : 0.25 + rand() * 0.7);
  const words: number[] = [];
  let x = prompt ? 0.09 : 0;
  while (x < length - 0.02) {
    const w = Math.min(0.04 + rand() * 0.22, length - x);
    words.push(x, x + w);
    x += w + 0.045;
  }
  return { words, length, prompt };
}

function build(kit: Kit): CustomBuild {
  const socket = new CylinderGeometry(0.11, 0.11, 0.14, 24).rotateZ(Math.PI / 2).translate(XTERM_SOCKET[0] - 0.07, XTERM_SOCKET[1], XTERM_SOCKET[2]);
  kit.solid(merge([wedge(), socket]), { tone: 0.4 });

  const screen = new Group();
  screen.position.set(0, (FRONT.y + BACK.y) / 2, (FRONT.z + BACK.z) / 2);
  screen.rotation.x = SLOPE - Math.PI / 2;
  kit.group.add(screen);
  screen.add(kit.solid(new BoxGeometry(SCREEN.w, SCREEN.h, 0.03).translate(0, 0, 0.015), { tone: 0.07, castShadow: false }));

  const text = kit.lines(new Array<number>(CAPACITY * 6).fill(0), { opacity: 1, dash: 0 });
  text.frustumCulled = false;
  screen.add(text);
  const position = text.geometry.getAttribute("position") as BufferAttribute;
  const buffer = position.array as Float32Array;

  const x0 = -SCREEN.w / 2 + MARGIN;
  const width = SCREEN.w - MARGIN * 2;
  const bottom = -SCREEN.h / 2 + MARGIN;
  const top = SCREEN.h / 2 - MARGIN;
  const z = 0.032;
  let seed = 97;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const rows: Row[] = Array.from({ length: ROWS + 1 }, () => makeRow(rand, width));
  let typed = rows[0].length * 0.4;
  let offset = 0;
  let idle = 1;
  let dirty = true;

  kit.onArrive((flowId) => {
    if (flowId !== "pty") return;
    idle = 0;
    dirty = true;
    typed += CHUNK;
    if (typed < rows[0].length) return;
    rows.unshift(makeRow(rand, width));
    rows.length = Math.min(rows.length, ROWS + 2);
    typed = 0;
    offset = Math.min(offset + 1, 3);
  });

  let n = 0;
  const seg = (ax: number, ay: number, bx: number, by: number): void => {
    if (n >= CAPACITY) return;
    buffer.set([ax, ay, z, bx, by, z], n * 6);
    n++;
  };

  function redraw(cursorOn: boolean): void {
    n = 0;
    rows.forEach((row, i) => {
      const y = bottom + (i - offset) * PITCH;
      if (y < bottom - 1e-3 || y > top + 1e-3) return;
      const shown = i === 0 ? typed : row.length;
      if (row.prompt) {
        seg(x0, y + 0.03, x0 + 0.035, y);
        seg(x0 + 0.035, y, x0, y - 0.03);
      }
      for (let w = 0; w < row.words.length; w += 2) {
        if (row.words[w] >= shown) break;
        seg(x0 + row.words[w], y, x0 + Math.min(row.words[w + 1], shown), y);
      }
      if (i === 0 && cursorOn) {
        const cx = x0 + Math.max(typed, row.prompt ? 0.09 : 0) + 0.02;
        for (let k = 0; k <= 5; k++) seg(cx, y - 0.035 + k * 0.014, cx + 0.05, y - 0.035 + k * 0.014);
      }
    });
    text.geometry.setDrawRange(0, n * 2);
    position.needsUpdate = true;
  }

  let cursorWas = true;
  kit.animate((dt, time) => {
    idle += dt;
    if (offset > 0) {
      offset = Math.max(offset - dt * 9, 0);
      dirty = true;
    }
    const cursorOn = kit.reducedMotion || idle < 0.5 || time % 1.1 < 0.6;
    if (cursorOn !== cursorWas) dirty = true;
    cursorWas = cursorOn;
    if (!dirty) return;
    dirty = false;
    redraw(cursorOn);
  });
  return { top: BACK.y };
}

export const xtermShape: PieceShape = { kind: "custom", build };
