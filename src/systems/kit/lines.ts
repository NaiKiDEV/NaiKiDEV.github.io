import type { Box3 } from "three";
import type { MarkRange, Marks } from "./marks";
import { PAINT } from "./palette";
import type { Request, Sim } from "./sim";
import type { Line, Side } from "./types";

const PITCH = 0.17;
const START = 0.3;
const ROWS = 9;
const MOVE = 9;
const RUN = 0.5;
const FADE = 6;
const JOIN = 0.012;
const TOP = { pitch: 0.19, rows: 3 };
const DOT = 0.38;
const FLOOR = 0.03;

export const MOST_WAITING = 380;

interface Waiter {
  at: number;
  goal: number;
  alpha: number;
  request: Request;
}

export interface LineSet {
  open(piece: string, side: Side): void;
  release(): void;
  update(sim: Sim | null, dt: number): void;
}

type Track = readonly (readonly [number, number, number])[];

function outline(box: Box3, round: boolean, offset: number, opening: Side, turn: number): [number, number][] {
  const { min, max } = box;
  const [cx, cz] = [(min.x + max.x) / 2, (min.z + max.z) / 2];
  const [hw, hd] = [(max.x - min.x) / 2, (max.z - min.z) / 2];
  const points: [number, number][] = [];
  if (round) {
    const r = Math.max(hw, hd) + offset;
    const n = Math.floor((Math.PI * 2 * r) / PITCH);
    for (let i = 0; i < n; i++) points.push([cx + Math.cos((i / n) * Math.PI * 2) * r, cz + Math.sin((i / n) * Math.PI * 2) * r]);
  } else {
    const arc = (Math.PI / 2) * offset;
    const total = 4 * (hw + hd) + 4 * arc;
    const n = Math.floor(total / PITCH);
    const sides = [2 * hd, 2 * hw, 2 * hd, 2 * hw];
    const corner: [number, number, number][] = [[hw, hd, 0], [-hw, hd, Math.PI / 2], [-hw, -hd, Math.PI], [hw, -hd, Math.PI * 1.5]];
    const along: [number, number][] = [[0, 1], [-1, 0], [0, -1], [1, 0]];
    const begin: [number, number][] = [[hw + offset, -hd], [hw, hd + offset], [-hw - offset, hd], [-hw, -hd - offset]];
    for (let i = 0; i < n; i++) {
      let s = (i / n) * total;
      for (let k = 0; k < 4; k++) {
        if (s < sides[k]) {
          points.push([cx + begin[k][0] + along[k][0] * s, cz + begin[k][1] + along[k][1] * s]);
          break;
        }
        s -= sides[k];
        if (s < arc) {
          const a = corner[k][2] + s / offset;
          points.push([cx + corner[k][0] + Math.cos(a) * offset, cz + corner[k][1] + Math.sin(a) * offset]);
          break;
        }
        s -= arc;
      }
    }
  }
  const facing: Record<Side, number> = { above: -Math.PI / 2, below: Math.PI / 2, left: Math.PI, right: 0 };
  const gap = facing[opening] - turn;
  const from = (p: [number, number]): number => {
    const a = Math.atan2((p[1] - cz) / (hd + offset), (p[0] - cx) / (hw + offset)) - gap;
    return ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  };
  const half = opening === "above" ? 0.95 : 0.6;
  return points.filter((p) => from(p) > half && from(p) < Math.PI * 2 - half).sort((a, b) => from(a) - from(b));
}

function around(box: Box3, round: boolean, opening: Side, turn: number): Track {
  const track: [number, number, number][] = [];
  for (let row = 0; row < ROWS; row++) {
    const points = outline(box, round, START + row * PITCH, opening, turn);
    if (row % 2 === 1) points.reverse();
    for (const [x, z] of points) track.push([x, FLOOR, z]);
  }
  return track;
}

function onTop(box: Box3): Track {
  const { min, max } = box;
  const columns = Math.floor((max.x - min.x - 0.2) / TOP.pitch);
  const [cx, cz] = [(min.x + max.x) / 2, (min.z + max.z) / 2];
  const track: [number, number, number][] = [];
  for (let c = 0; c < columns; c++) {
    for (let k = 0; k < TOP.rows; k++) {
      const row = c % 2 === 0 ? k : TOP.rows - 1 - k;
      track.push([cx - ((columns - 1) / 2 - c) * TOP.pitch, max.y + 0.02, cz + (row - (TOP.rows - 1) / 2) * TOP.pitch]);
    }
  }
  return track;
}

export function createLines(marks: Marks, defs: readonly Line[], perMark: number, indexOf: (piece: string) => number, shapeOf: (piece: string) => { box: Box3; round: boolean }, turn: number): LineSet {
  const lines = defs.map((def) => {
    const { box, round } = shapeOf(def.piece);
    const track = def.where === "top" ? onTop(box) : around(box, round, "above", turn);
    const most = def.where === "top" ? track.length : MOST_WAITING;
    const range: MarkRange = marks.claim(most, indexOf(def.piece), "dot");
    return { def, box, round, track, range, waiting: new Map<Request, Waiter>(), leaving: [] as Waiter[], shown: 0, side: "above" as Side, fresh: true };
  });
  type Kept = (typeof lines)[number];

  function read(line: Kept, sim: Sim): void {
    const pool = sim.pools.get(line.def.pool);
    const step = line.def.where === "top" ? 1 : perMark;
    for (const w of line.waiting.values()) w.goal = -1;
    if (pool) {
      for (let i = 0; i < pool.queue.length; i++) {
        const request = pool.queue[i];
        if (step > 1 && request.id % step !== 0) continue;
        const goal = i / step;
        if (goal >= line.range.count - 1) break;
        const known = line.waiting.get(request);
        if (known) known.goal = goal;
        else line.waiting.set(request, { at: goal, goal, alpha: line.fresh ? -goal * JOIN : 0, request });
      }
    }
    for (const [request, w] of line.waiting) {
      if (w.goal >= 0) continue;
      line.waiting.delete(request);
      line.leaving.push(w);
    }
    line.fresh = false;
  }

  function draw(line: Kept, w: Waiter, index: number): void {
    const { track, range } = line;
    const at = Math.min(Math.max(w.at, 0), track.length - 1);
    const i = Math.floor(at);
    const a = track[i];
    const b = track[Math.min(i + 1, track.length - 1)];
    const t = at - i;
    const mark = range.start + index;
    const half = (line.def.where === "top" ? TOP.pitch : PITCH) * DOT;
    marks.place(mark, { centre: [Math.fround(a[0] + (b[0] - a[0]) * t), a[1], Math.fround(a[2] + (b[2] - a[2]) * t)], across: [Math.fround(half), 0, 0], up: [0, 0, Math.fround(-half)] });
    marks.paint(mark, PAINT[w.request.paint]);
    marks.state(mark, 1, 0, Math.max(w.alpha, 0));
  }

  function step(line: Kept, dt: number): void {
    let index = 0;
    const ease = 1 - Math.exp(-dt * MOVE);
    for (const w of line.waiting.values()) {
      w.at += (w.goal - w.at) * ease;
      w.alpha = Math.min(1, w.alpha + dt * FADE);
      if (index < line.range.count) draw(line, w, index++);
    }
    for (const w of line.leaving) {
      w.at -= Math.max(line.shown / RUN, 20) * dt;
      if (w.at <= 0) w.alpha -= dt * FADE * 2;
      if (w.alpha > 0 && index < line.range.count) draw(line, w, index++);
    }
    if (line.leaving.length > 0) line.leaving = line.leaving.filter((w) => w.alpha > 0);
    for (let i = index; i < line.shown; i++) marks.state(line.range.start + i, 0, 0, 0);
    line.shown = index;
  }

  return {
    open(piece, side) {
      for (const line of lines) {
        if (line.def.piece !== piece || line.def.where === "top" || line.side === side) continue;
        line.side = side;
        line.track = around(line.box, line.round, side, turn);
      }
    },
    release() {
      for (const line of lines) {
        for (const w of line.waiting.values()) line.leaving.push(w);
        line.waiting.clear();
        line.fresh = true;
      }
    },
    update(sim, dt) {
      for (const line of lines) {
        if (sim) read(line, sim);
        step(line, dt);
      }
    },
  };
}
