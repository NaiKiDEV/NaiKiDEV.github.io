import { Vector3 } from "three";
import { INK } from "../../scene/materials";
import { GOLDEN } from "./ground";
import type { MarkRange, Marks } from "./marks";
import { PAINT } from "./palette";
import { frameOf, packInto } from "./seats";
import type { Sim } from "./sim";
import type { Board, Paint } from "./types";

const FILL = 16;
const EMPTY = 9;
const SLIDE = 7;
const FLASH = 0.8;
const LOOSEST = 0.3;
const SEAT_RIM = 0.42;
const HOTTEST = 3;

type Slots = Extract<Board, { kind: "slots" }>;
type Calls = Extract<Board, { kind: "calls" }>;
type Lamps = Extract<Board, { kind: "lamps" }>;
type Pack = Extract<Board, { kind: "pack" }>;
type Stored = Extract<Board, { kind: "stored" }>;

export interface BoardSet {
  update(sim: Sim, counts: Readonly<Record<string, number>>, dt: number): void;
  touch(piece: string, partner: string, seed: number, paint: Paint): void;
}

interface Runner {
  piece: string;
  update(sim: Sim, counts: Readonly<Record<string, number>>, dt: number): void;
  touch?(partner: string, seed: number, paint: Paint): void;
}

const toward = (now: number, goal: number, dt: number, rate: number): number => {
  const next = now + (goal - now) * (1 - Math.exp(-dt * rate));
  return Math.abs(goal - next) < 0.004 ? goal : next;
};

function slots(def: Slots, marks: Marks, range: MarkRange): Runner {
  const level = new Float32Array(def.seats.length);
  const rim = new Float32Array(def.seats.length);
  def.seats.forEach((seat, i) => marks.place(range.start + i, frameOf(seat)));
  return {
    piece: def.piece,
    update(sim, _, dt) {
      const pool = sim.pools.get(def.pool);
      for (let i = 0; i < level.length; i++) {
        const holder = pool?.slots[i] ?? null;
        if (holder) marks.paint(range.start + i, PAINT[holder.paint]);
        level[i] = toward(level[i], holder ? 1 : 0, dt, holder ? FILL : EMPTY);
        rim[i] = toward(rim[i], holder || i < (pool?.size ?? 0) ? 1 : 0, dt, EMPTY);
        marks.state(range.start + i, level[i], SEAT_RIM, rim[i]);
      }
    },
  };
}

function calls(def: Calls, marks: Marks, range: MarkRange): Runner {
  const level = new Float32Array(def.most);
  const spacing = def.radius * Math.sqrt(Math.PI / def.most);
  const half = Math.fround(spacing * 0.36);
  for (let i = 0; i < def.most; i++) {
    const r = def.radius * Math.sqrt((i + 0.5) / def.most);
    marks.place(range.start + i, { centre: [Math.cos(i * GOLDEN) * r, def.y, Math.sin(i * GOLDEN) * r], across: [half, 0, 0], up: [0, 0, -half] });
  }
  return {
    piece: def.piece,
    update(sim, _, dt) {
      const pools = def.pools.flatMap((id) => {
        const pool = sim.pools.get(id);
        return pool && pool.slots.some((s) => s !== null) ? [pool.slots] : [];
      });
      for (let i = 0; i < level.length; i++) {
        const slots = pools[i % Math.max(pools.length, 1)];
        const holder = slots?.[Math.floor(i / pools.length)] ?? null;
        if (holder) marks.paint(range.start + i, PAINT[holder.paint]);
        level[i] = toward(level[i], holder ? 1 : 0, dt, holder ? FILL : EMPTY);
        marks.state(range.start + i, level[i], 0, level[i]);
      }
    },
  };
}

function lamps(def: Lamps, marks: Marks, range: MarkRange): Runner {
  const level = new Float32Array(def.seats.length);
  def.seats.forEach((seat, i) => marks.place(range.start + i, frameOf(seat)));
  return {
    piece: def.piece,
    update(_, __, dt) {
      level.forEach((l, i) => {
        level[i] = Math.max(0, l - dt / FLASH);
        marks.state(range.start + i, 1, 0, Math.min(level[i] * 1.6, 1));
      });
    },
    touch(partner, seed, paint) {
      if (!def.partners.includes(partner)) return;
      const i = Math.floor(seed * level.length);
      level[i] = 1;
      marks.paint(range.start + i, PAINT[paint]);
    },
  };
}

function pack(def: Pack, marks: Marks, range: MarkRange): Runner {
  const x = new Float32Array(def.most);
  const z = new Float32Array(def.most);
  const side = new Float32Array(def.most);
  const level = new Float32Array(def.most);
  const flash = new Float32Array(def.most);
  const lit = new Set<number>();
  const tint = new Vector3();
  let shown = 0;
  let settled = -1;

  function draw(i: number, dt: number): void {
    flash[i] = Math.max(0, flash[i] - dt / FLASH);
    if (flash[i] === 0) {
      lit.delete(i);
      marks.paint(range.start + i, INK);
    }
    marks.state(range.start + i, level[i], 0, level[i] * (flash[i] > 0 ? 1 : 0.72));
  }

  function pull(count: number, dt: number): boolean {
    const fit = packInto(Math.max(count, 1), def.width, def.depth, LOOSEST);
    const [left, top] = [def.centre[0] - (fit.columns * fit.pitch) / 2, def.centre[2] - (fit.rows * fit.pitch) / 2];
    let moving = false;
    for (let i = 0; i < Math.max(count, shown); i++) {
      const on = i < count;
      if (on) {
        const [gx, gz] = [left + ((i % fit.columns) + 0.5) * fit.pitch, top + (Math.floor(i / fit.columns) + 0.5) * fit.pitch];
        const fresh = level[i] < 0.01;
        x[i] = fresh ? gx : toward(x[i], gx, dt, SLIDE);
        z[i] = fresh ? gz : toward(z[i], gz, dt, SLIDE);
        side[i] = fresh ? fit.pitch : toward(side[i], fit.pitch, dt, SLIDE);
        moving ||= x[i] !== Math.fround(gx) || z[i] !== Math.fround(gz) || side[i] !== Math.fround(fit.pitch);
      }
      level[i] = toward(level[i], on ? 1 : 0, dt, SLIDE);
      moving ||= level[i] !== (on ? 1 : 0);
      const half = side[i] * 0.36;
      marks.place(range.start + i, { centre: [Math.fround(x[i]), def.centre[1], Math.fround(z[i])], across: [Math.fround(half), 0, 0], up: [0, 0, Math.fround(-half)] });
      draw(i, dt);
    }
    shown = count;
    while (shown < def.most && level[shown] > 0) shown++;
    return moving;
  }

  return {
    piece: def.piece,
    update(_, counts, dt) {
      const count = Math.min(Math.round((counts[def.count] ?? 0) / def.per), def.most);
      if (count !== settled) settled = pull(count, dt) ? -1 : count;
      else for (const i of lit) draw(i, dt);
    },
    touch(partner, seed, paint) {
      if (!def.partners.includes(partner) || shown === 0) return;
      const i = Math.floor(seed * shown);
      flash[i] = 1;
      lit.add(i);
      marks.paint(range.start + i, tint.copy(PAINT[paint]));
    },
  };
}

function stored(def: Stored, marks: Marks, range: MarkRange): Runner {
  const level = new Float32Array(def.most);
  const color = new Vector3();
  const half = def.spacing * 0.4;
  for (let i = 0; i < def.most; i++) {
    const r = def.spacing * 0.56 * Math.sqrt(i + 0.5);
    marks.place(range.start + i, { centre: [Math.cos(i * GOLDEN) * r, def.y, Math.sin(i * GOLDEN) * r], across: [half, 0, 0], up: [0, 0, -half] });
  }
  return {
    piece: def.piece,
    update(sim, _, dt) {
      const total = (sim.gauges.get(def.source) ?? 0) / def.per;
      const fills = sim.fills.get(def.source);
      const heat = sim.heat.get(def.source);
      for (let i = 0; i < def.most; i++) {
        const held = def.held === "count" ? Math.min(Math.max(total - i, 0), 1) : Math.min(Math.max(fills?.[i] ?? 0, 0), 1);
        level[i] = toward(level[i], held, dt, EMPTY);
        const warm = Math.min(Math.log10(1 + (heat?.[i] ?? 0)) / HOTTEST, 1);
        const filling = def.held === "count" && total - i > 0 && total - i < 1;
        color.copy(INK).lerp(PAINT[filling ? "upload" : def.paint], filling ? 1 : Math.min(warm * 2.2, 1));
        marks.paint(range.start + i, color);
        marks.state(range.start + i, level[i] * (0.5 + warm * 0.5), 0, level[i] > 0 ? 0.4 + Math.min(warm * 1.4, 0.6) : 0);
      }
    },
  };
}

export const boardMarks = (board: Board): number => ("seats" in board ? board.seats.length : board.most);

export function createBoards(marks: Marks, defs: readonly Board[], indexOf: (piece: string) => number): BoardSet {
  const runners = defs.map((def): Runner => {
    const range = marks.claim(boardMarks(def), indexOf(def.piece), def.kind === "lamps" || def.kind === "calls" || (def.kind === "slots" && def.shape !== "dot") ? "square" : "dot");
    if (def.kind === "slots") return slots(def, marks, range);
    if (def.kind === "calls") return calls(def, marks, range);
    if (def.kind === "lamps") return lamps(def, marks, range);
    return def.kind === "pack" ? pack(def, marks, range) : stored(def, marks, range);
  });
  return {
    update(sim, counts, dt) {
      for (const r of runners) r.update(sim, counts, dt);
    },
    touch(piece, partner, seed, paint) {
      for (const r of runners) if (r.piece === piece) r.touch?.(partner, seed, paint);
    },
  };
}
