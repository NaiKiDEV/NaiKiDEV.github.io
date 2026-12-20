import { blend, initial, predict, step as advance, type State } from "./scene.ts";

export const TICKS = 7200;
export const CAP = 4;
export const HISTORY = 480;
export const TRAIL = 48;

export type Variant = "variable" | "fixed" | "interpolated" | "extrapolated" | "capped";
export type Pattern = "30" | "60" | "144" | "irregular" | "hitch" | "slow";
export type Durations = (index: number, lastSteps: number, step: number) => number;

export const VARIANTS: readonly Variant[] = ["variable", "fixed", "interpolated", "extrapolated", "capped"];
export const PATTERNS: readonly Pattern[] = ["30", "60", "144", "irregular", "hitch", "slow"];
export const STEPS = { "10": 72, "20": 144, "40": 288 } as const;
export type StepId = keyof typeof STEPS;

const IRREGULAR = [72, 96, 110, 120, 120, 130, 150, 180, 240, 300];
export const HITCH = 1800;
export const HITCH_EVERY = 240;
export const HITCH_AT = 120;
const RENDER = 50;

function mix(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function durations(pattern: Pattern): Durations {
  switch (pattern) {
    case "30":
      return () => 240;
    case "60":
      return () => 120;
    case "144":
      return () => 50;
    case "irregular":
      return (index) => IRREGULAR[mix(index) % IRREGULAR.length]!;
    case "hitch":
      return (index) => (index % HITCH_EVERY === HITCH_AT ? HITCH : 120);
    case "slow":
      return (_index, lastSteps, step) => RENDER + Math.round((lastSteps * step * 5) / 4);
  }
}

export interface Frame {
  readonly index: number;
  readonly time: number;
  readonly delta: number;
  readonly steps: number;
  readonly ends: readonly number[];
  readonly before: number;
  readonly after: number;
  readonly dropped: number;
  readonly factor: number | null;
  readonly shown: number;
}

export interface Mark {
  readonly state: State;
  readonly at: number;
}

export interface LoopConfig {
  readonly variant: Variant;
  readonly durations: Durations;
  readonly step: number;
  readonly cap?: number;
}

export class Loop {
  readonly variant: Variant;
  readonly step: number;
  readonly cap: number;
  private readonly durations: Durations;
  time = 0;
  sim = 0;
  acc = 0;
  dropped = 0;
  steps = 0;
  index = 0;
  prev: State;
  cur: State;
  lastSteps = 0;
  readonly frames: Frame[] = [];
  readonly trail: Mark[] = [];

  constructor(config: LoopConfig) {
    this.variant = config.variant;
    this.step = config.step;
    this.cap = config.cap ?? CAP;
    this.durations = config.durations;
    this.prev = initial();
    this.cur = this.prev;
    this.trail.push({ state: this.cur, at: 0 });
  }

  get fixed(): boolean {
    return this.variant !== "variable";
  }

  get blends(): boolean {
    return this.variant === "interpolated" || this.variant === "capped";
  }

  nextDelta(): number {
    return this.durations(this.index + 1, this.lastSteps, this.step);
  }

  private mark(at: number): void {
    this.trail.push({ state: this.cur, at });
    if (this.trail.length > TRAIL) this.trail.shift();
  }

  next(): Frame {
    const delta = this.nextDelta();
    this.index++;
    this.time += delta;
    const ends: number[] = [];
    let before = 0;
    let drop = 0;
    if (!this.fixed) {
      this.prev = this.cur;
      this.cur = advance(this.cur, delta / TICKS);
      this.sim += delta;
      this.steps++;
      ends.push(this.time);
      this.mark(this.time);
    } else {
      this.acc += delta;
      before = this.acc;
      const limit = this.variant === "capped" ? this.cap : Infinity;
      while (this.acc >= this.step && ends.length < limit) {
        this.prev = this.cur;
        this.cur = advance(this.cur, this.step / TICKS);
        this.acc -= this.step;
        this.sim += this.step;
        this.steps++;
        ends.push(this.time - this.acc);
        this.mark(this.time - this.acc);
      }
      if (this.acc >= this.step) {
        drop = this.acc - (this.acc % this.step);
        this.acc -= drop;
        this.dropped += drop;
      }
    }
    this.lastSteps = ends.length;
    const frame: Frame = {
      index: this.index,
      time: this.time,
      delta,
      steps: ends.length,
      ends,
      before,
      after: this.acc,
      dropped: drop,
      factor: this.blends ? this.acc / this.step : null,
      shown: this.shownAt(),
    };
    this.frames.push(frame);
    if (this.frames.length > HISTORY) this.frames.shift();
    return frame;
  }

  shownAt(): number {
    switch (this.variant) {
      case "variable":
        return this.time;
      case "fixed":
        return this.time - this.acc;
      case "extrapolated":
        return this.time;
      default:
        return this.time - this.step;
    }
  }

  runTo(target: number): void {
    while (this.time + this.nextDelta() <= target) this.next();
  }

  factor(): number {
    return this.acc / this.step;
  }

  drawn(): State {
    switch (this.variant) {
      case "variable":
      case "fixed":
        return this.cur;
      case "extrapolated":
        return predict(this.cur, this.acc / TICKS);
      default:
        return blend(this.prev, this.cur, this.factor());
    }
  }
}

export function createLoop(variant: Variant, pattern: Pattern, step: StepId = "20"): Loop {
  return new Loop({ variant, durations: durations(pattern), step: STEPS[step] });
}
