import type { GutterMark } from "../kit/types.ts";
import { clockOf, type Clock } from "./clock.ts";
import { drawFlights, drawWires } from "./flow-view.ts";
import { drawInputs } from "./inputs-view.ts";
import { layoutOf, type Box, type Layout } from "./layout.ts";
import { Pen } from "./pen.ts";
import { rgba } from "./palette.ts";
import type { Scene } from "./scene.ts";
import type { Shot } from "./shot.ts";
import { drawStacks } from "./stack-view.ts";
import { barOf, drawTime } from "./time-view.ts";
import { cacheTitle, counted, megabytes } from "./words.ts";

export interface Emphasis {
  readonly pointed: number;
  readonly lit: ReadonlySet<number> | null;
  readonly files: ReadonlySet<number>;
}

export interface Hit {
  readonly step: number;
  readonly file: number;
}

const NONE: Hit = { step: -1, file: -1 };

function inside(b: Box, x: number, y: number): boolean {
  return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
}

export class BuildView {
  private readonly pen: Pen;
  private scene: Scene | null = null;
  private layout: Layout | null = null;
  private clock: Clock | null = null;
  private built = false;
  private started = -Infinity;
  private room = { width: 0, height: 0 };
  private narrow = false;

  constructor(canvas: HTMLCanvasElement) {
    this.pen = new Pen(canvas);
  }

  resize(width: number, height: number, narrow: boolean): void {
    this.room = { width, height };
    this.narrow = narrow;
    this.pen.forget();
    this.arrange();
  }

  show(scene: Scene, built: boolean, now: number | null): void {
    this.scene = scene;
    this.built = built;
    this.clock = clockOf(scene);
    this.started = now ?? -Infinity;
    this.arrange();
  }

  replay(now: number): void {
    this.started = now;
  }

  private arrange(): void {
    if (!this.scene || this.room.width < 60 || this.room.height < 60) {
      this.layout = null;
      return;
    }
    this.layout = layoutOf(this.scene, this.room, this.narrow);
    this.pen.size(this.layout.width, this.layout.height);
  }

  get overflows(): boolean {
    return this.layout !== null && (this.layout.height > this.room.height + 1 || this.layout.width > this.room.width + 1);
  }

  private until(): number {
    if (!this.clock) return 0;
    return this.built ? this.clock.end : this.clock.looked;
  }

  time(now: number): number {
    const t = now - this.started;
    return t >= this.until() ? Infinity : t;
  }

  busy(now: number): boolean {
    return this.layout !== null && this.time(now) !== Infinity;
  }

  running(now: number): number {
    if (!this.clock || !this.built) return -1;
    const t = this.time(now);
    if (t === Infinity) return -1;
    let found = -1;
    let longest = 0;
    for (const [step, beat] of this.clock.beats) {
      if (!beat.run || t < beat.run[0] || t >= beat.run[1]) continue;
      const length = beat.run[1] - beat.run[0];
      if (length > longest) {
        longest = length;
        found = step;
      }
    }
    return found;
  }

  tones(now: number): Record<number, GutterMark> {
    const out: Record<number, GutterMark> = {};
    const { scene, clock } = this;
    if (!scene || !clock) return out;
    const t = this.time(now);
    const failed = /^line (\d+):/.exec(scene.plan.error);
    if (failed) out[Number(failed[1])] = { tone: "error" };
    for (const step of scene.plan.steps) {
      if (step.state === "skip" || step.state === "blocked") out[step.line] = { tone: "dim" };
      else if (step.state === "error") out[step.line] = { tone: "error" };
    }
    for (const [i, layer] of scene.layers) {
      if (layer.fate !== "cached" && layer.fate !== "shared" && layer.fate !== "made") continue;
      const seen = t >= (clock.beats.get(i)?.look ?? 0);
      out[layer.line] = { tone: !seen ? "dim" : layer.fate === "made" ? "run" : "hit" };
    }
    return out;
  }

  hit(x: number, y: number): Hit {
    const { layout, scene } = this;
    if (!layout || !scene) return NONE;
    for (const column of layout.columns) {
      for (const row of column.rows) if (inside(row.box, x, y)) return { step: row.step, file: -1 };
      if (column.config) {
        for (const line of column.config.lines) if (Math.abs(line.y - y) <= 8 && x > layout.width * 0.2) return { step: line.step, file: -1 };
      }
    }
    if (y >= layout.inputs.y - 4 && y <= layout.inputs.y + 28) {
      let best = -1;
      let distance = 8;
      layout.inputs.marks.forEach((p, i) => {
        const d = Math.hypot(p.x - x, (p.y - y) * 0.5);
        if (d < distance) {
          distance = d;
          best = i;
        }
      });
      if (best >= 0) return { step: -1, file: scene.marks[best]?.file ?? -1 };
    }
    if (y >= layout.time.y - 2 && y <= layout.time.axis) {
      const shot = this.shot(Infinity, { pointed: -1, lit: null, files: new Set() });
      for (const layer of scene.layers.values()) {
        const b = shot && barOf(shot, layer);
        if (b && inside({ x: b.x - 2, y: b.y - 1, w: b.w + 4, h: b.h + 2 }, x, y)) return { step: layer.step, file: -1 };
      }
    }
    return NONE;
  }

  private shot(t: number, e: Emphasis): Shot | null {
    const { scene, layout, clock } = this;
    return scene && layout && clock ? { scene, layout, clock, built: this.built, t, pointed: e.pointed, lit: e.lit, litFiles: e.files } : null;
  }

  draw(now: number, emphasis: Emphasis): void {
    const shot = this.shot(this.time(now), emphasis);
    if (!shot) return;
    const { pen } = this;
    pen.clear();
    if (shot.layout.single) this.titles(shot);
    this.ground(shot);
    if (emphasis.pointed >= 0) {
      const row = shot.layout.rows.get(emphasis.pointed);
      if (row) {
        pen.ctx.fillStyle = rgba(pen.colors.pointed, 0.1);
        pen.ctx.fillRect(row.box.x, row.box.y, row.box.w, row.box.h);
      }
    }
    drawWires(pen, shot);
    drawStacks(pen, shot);
    drawInputs(pen, shot);
    drawTime(pen, shot);
    drawFlights(pen, shot);
    if (emphasis.pointed >= 0) this.outline(shot, emphasis.pointed);
  }

  private outline(shot: Shot, step: number): void {
    const row = shot.layout.rows.get(step);
    if (!row) return;
    const { pen } = this;
    pen.frame(row.slab, pen.colors.pointed);
    pen.frame({ x: row.slab.x + 1, y: row.slab.y + 1, w: row.slab.w - 2, h: row.slab.h - 2 }, rgba(pen.colors.pointed, 0.6));
    const layer = shot.scene.layers.get(step);
    const bar = layer && barOf(shot, layer);
    if (bar) pen.frame({ x: bar.x - 1, y: bar.y - 1, w: bar.w + 2, h: bar.h + 2 }, pen.colors.pointed);
  }

  private titles(shot: Shot): void {
    const { pen } = this;
    const { scene, layout } = shot;
    const row = layout.columns[0]?.rows[0];
    if (!row) return;
    const { colors } = pen;
    const small = layout.narrow ? 11 : 12;
    const stored = shot.built ? [...scene.layers.values()].filter((l) => l.fate === "made" && shot.t >= (shot.clock.beats.get(l.step)?.keep?.[1] ?? Infinity)).length : 0;
    const total = scene.entries + stored;
    pen.sans(small, 560);
    const cw = pen.write(layout.narrow ? "Cache" : cacheTitle(scene), row.slot.x, 12, colors.text);
    pen.write("Image", row.slab.x, 12, colors.text);
    if (!layout.narrow) pen.write("Steps", row.text.x, 12, colors.text);
    pen.mono(11);
    pen.write(layout.narrow ? String(total) : counted(total, "entry", "entries"), row.slot.x + row.slot.w, 12, colors.muted, row.slot.w - cw - 6, "right");
    const failed = scene.plan.error !== "";
    pen.write(failed ? "none" : megabytes(scene.plan.bytes), row.slab.x + row.slab.w, 12, failed ? colors.error : colors.text, Infinity, "right");
    if (!layout.narrow && row.text.w > 170) pen.write(failed ? "" : `${counted(scene.plan.layers, "layer", "layers")} on the base`, row.text.x + row.text.w, 12, colors.muted, Infinity, "right");
  }

  private ground(shot: Shot): void {
    const { pen } = this;
    const { colors } = pen;
    const { layout, scene } = shot;
    if (layout.single) {
      const row = layout.columns[0]?.rows[0];
      if (row) {
        pen.line(row.slot.x - 6, layout.ground + 0.5, row.slot.x + row.slot.w + 4, layout.ground + 0.5, colors.lineStrong);
        pen.line(row.slab.x - 4, layout.ground + 0.5, row.slab.x + row.slab.w, layout.ground + 0.5, colors.lineStrong);
      }
    } else {
      for (const c of layout.columns) {
        const strong = scene.columns.find((x) => x.stage === c.stage)?.target;
        pen.line(c.x, c.foot + 0.5, c.x + c.w, c.foot + 0.5, strong ? colors.text : colors.lineStrong);
      }
    }
    if (scene.columns.length === 0 || scene.layers.size === 0) {
      pen.mono(12);
      pen.write(scene.plan.error || "no FROM line", 0, 14, colors.error);
    }
  }
}
