import { frameAt, stopsOf, type Frame, type Hop, type Tape } from "./record.ts";

export interface PlayerHooks {
  readonly frame: (frame: Frame, animate: boolean) => void;
  readonly travel: (hop: Hop, index: number, progress: number) => void;
  readonly leave: (index: number) => void;
  readonly arrive: (hop: Hop) => void;
  readonly time: (t: number) => void;
  readonly state: (playing: boolean, ended: boolean) => void;
}

const RATE = 0.8;
const MAX_STEP = 50;

export class Player {
  private readonly hooks: PlayerHooks;
  private tape: Tape | null = null;
  private stops: number[] = [];
  private t = 0;
  private shown = -1;
  private until = 0;
  private raf = 0;
  private last = 0;
  private readonly moving = new Set<number>();

  constructor(hooks: PlayerHooks) {
    this.hooks = hooks;
  }

  get playing(): boolean {
    return this.raf !== 0;
  }

  get loaded(): Tape | null {
    return this.tape;
  }

  get time(): number {
    return this.t;
  }

  get step(): { index: number; count: number } {
    const index = this.stops.findIndex((s) => s > this.t + 0.5);
    return { index: index < 0 ? this.stops.length - 1 : Math.max(0, index - 1), count: this.stops.length - 1 };
  }

  load(tape: Tape, at: "start" | "end"): void {
    this.halt();
    this.clearMoving();
    this.tape = tape;
    this.stops = stopsOf(tape);
    this.shown = -1;
    this.t = at === "end" ? tape.length : 0;
    this.paint(false);
    this.report();
  }

  unload(): void {
    this.halt();
    this.clearMoving();
    this.tape = null;
    this.stops = [];
    this.shown = -1;
    this.t = 0;
    this.report();
  }

  play(): void {
    if (!this.tape) return;
    if (this.t >= this.tape.length) this.jump(0);
    this.run(this.tape.length);
  }

  pause(): void {
    this.halt();
    this.report();
  }

  next(): void {
    if (!this.tape) return;
    if (this.t >= this.tape.length) this.jump(0);
    this.run(this.stops.find((s) => s > this.t + 0.5) ?? this.tape.length);
  }

  previous(): void {
    this.halt();
    this.jump([...this.stops].reverse().find((s) => s < this.t - 0.5) ?? 0);
    this.report();
  }

  seek(t: number): void {
    this.halt();
    this.jump(t);
    this.report();
  }

  private jump(t: number): void {
    if (!this.tape) return;
    this.t = Math.max(0, Math.min(this.tape.length, t));
    this.paint(false);
  }

  private run(until: number): void {
    this.until = until;
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
    this.report();
  }

  private halt(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private readonly tick = (now: number): void => {
    const { tape } = this;
    if (!tape) return;
    const before = this.t;
    this.t = Math.min(this.until, before + Math.min(MAX_STEP, Math.max(0, now - this.last)) * RATE);
    this.last = now;
    this.paint(true);
    for (const hop of tape.hops) if (hop.t1 > before && hop.t1 <= this.t) this.hooks.arrive(hop);
    if (this.t >= this.until) {
      this.raf = 0;
      this.report();
      return;
    }
    this.raf = requestAnimationFrame(this.tick);
  };

  private clearMoving(): void {
    for (const index of this.moving) this.hooks.leave(index);
    this.moving.clear();
  }

  private paint(animate: boolean): void {
    const { tape, t } = this;
    if (!tape) return;
    const index = frameAt(tape, t);
    if (index !== this.shown) {
      this.shown = index;
      this.hooks.frame(tape.frames[index]!, animate);
    }
    tape.hops.forEach((hop, i) => {
      if (t > hop.t0 && t < hop.t1) {
        this.moving.add(i);
        this.hooks.travel(hop, i, (t - hop.t0) / (hop.t1 - hop.t0));
      } else if (this.moving.delete(i)) this.hooks.leave(i);
    });
    this.hooks.time(t);
  }

  private report(): void {
    this.hooks.state(this.playing, !this.tape || this.t >= this.tape.length);
  }
}
