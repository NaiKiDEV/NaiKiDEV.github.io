import type { Command } from "./commands.ts";
import { perform, type Effect } from "./effects.ts";
import type { Entity } from "./entity.ts";
import { Ledger } from "./ledger.ts";
import { DT } from "./scene.ts";
import { plan, type Runner, type System } from "./schedule.ts";
import { START, layout, type Bar, type Mode, type Timeline, type Wall, type Work } from "./timeline.ts";

export type Pace = "step" | "frame" | "clock" | "fast";

interface Run {
  readonly pace: Pace;
  left: number;
  due: number;
  readonly until: number;
}

interface Scan {
  readonly system: System;
  readonly start: number;
  readonly length: number;
}

interface Clock {
  readonly start: number;
  readonly length: number;
  readonly frame: number;
}

export interface PlayerHooks {
  effect(e: Effect, at: number, length: number): void;
  moved(): void;
}

const FRAME_MS = DT * 1000;
const CLOCK_MS_PER_ROW = 3.6;

export function scanLength(rows: number, pace: Pace): number {
  return pace === "step" ? Math.min(1150, 420 + rows * 3.4) : Math.min(400, 170 + rows * 0.9);
}

export function commandGap(count: number, pace: Pace): number {
  const n = Math.max(1, count);
  return pace === "step" ? Math.min(240, Math.max(60, 1700 / n)) : Math.min(80, Math.max(22, 460 / n));
}

export class Player {
  runner: Runner;
  ledger: Ledger | null;
  followed: Entity | null = null;
  cores = 3;
  mode: Mode = "batches";
  timeline: Timeline | null = null;
  reference: { end: number; label: string } | null = null;
  domain = 1;
  private readonly hooks: PlayerHooks;
  timed: boolean;
  private run: Run | null = null;
  private scan: Scan | null = null;
  private clock: Clock | null = null;
  private work: Work = { rows: () => 0, recorded: () => 0 };

  constructor(runner: Runner, hooks: PlayerHooks, timed: boolean, counted: boolean) {
    this.runner = runner;
    this.hooks = hooks;
    this.timed = timed;
    this.ledger = counted ? new Ledger(runner.world) : null;
    this.lookAhead();
  }

  recount(): void {
    if (this.ledger) this.ledger = new Ledger(this.runner.world);
  }

  get playing(): boolean {
    return this.run !== null && this.run.left === Infinity;
  }

  get fast(): boolean {
    return this.run?.pace === "fast";
  }

  get running(): boolean {
    return this.run !== null || this.scan !== null;
  }

  start(pace: Pace, left: number, now: number, until = Infinity): void {
    const whole = pace === "clock" && this.runner.cursor === 0;
    this.run = { pace: pace === "clock" && !whole ? "frame" : pace, left, due: now, until };
    if (whole) this.openClock(now);
  }

  replay(system: System, now: number): void {
    const ran = this.runner.ran.get(system.name);
    if (ran) this.scan = { system, start: now, length: scanLength(ran.rows, "step") };
  }

  shown(now: number): { system: System; rows: number; running: boolean } | null {
    if (this.clock && this.timeline) {
      const t = this.clockAt(now);
      const active = this.timeline.bars.filter((b) => b.start <= t && b.end > t);
      const main = active.reduce<Bar | null>((a, b) => (!a || b.rows > a.rows ? b : a), null);
      return main ? { system: main.system, rows: Math.max(0, main.from + t - main.start - START), running: true } : null;
    }
    if (!this.scan) return null;
    const p = Math.min(1, Math.max(0, (now - this.scan.start) / this.scan.length));
    const rows = this.runner.ran.get(this.scan.system.name)?.rows ?? 0;
    return { system: this.scan.system, rows: p * rows, running: p < 1 };
  }

  active(now: number): Set<string> {
    if (!this.clock || !this.timeline) return new Set();
    const t = this.clockAt(now);
    return new Set(this.timeline.bars.filter((b) => b.start <= t && b.end > t).map((b) => b.system.name));
  }

  private clockAt(now: number): number {
    const c = this.clock;
    return c && this.timeline ? Math.min(1, Math.max(0, (now - c.start) / c.length)) * this.timeline.end : 0;
  }

  head(now: number): number | null {
    return this.clock ? this.clockAt(now) : null;
  }

  barProgress(b: Bar, now: number): number {
    if (this.clock) return (this.clockAt(now) - b.start) / (b.end - b.start);
    const at = this.runner.plan.steps.findIndex((s) => s.kind === "system" && s.system === b.system);
    if (this.scan?.system === b.system && now < this.scan.start + this.scan.length) return (now - this.scan.start) / this.scan.length;
    return this.runner.cursor === 0 && !this.runner.syncing ? 1 : at < this.runner.cursor ? 1 : 0;
  }

  wallProgress(w: Wall): number {
    const { runner } = this;
    if (runner.syncing && runner.cursor === w.step) return runner.syncing.at / Math.max(1, runner.syncing.queue.length);
    return runner.cursor === 0 && !runner.syncing ? 1 : w.step < runner.cursor ? 1 : 0;
  }

  lookAhead(fromStart = false): void {
    if (!this.timed) return;
    const { runner } = this;
    let source = runner;
    if (runner.syncing) return;
    if (runner.cursor > 0 || fromStart || !runner.ran.size) {
      source = runner.fork();
      source.tracing = true;
      source.stepFrame();
    }
    const ran = new Map(source.ran);
    this.work = { rows: (name) => ran.get(name)?.rows ?? 0, recorded: (name) => ran.get(name)?.recorded ?? 0 };
    this.relayout();
  }

  relayout(): void {
    if (!this.timed) return;
    const { work, cores, mode } = this;
    const own = this.runner.plan;
    const usual = plan(own.systems);
    const same = usual.steps.length === own.steps.length;
    this.timeline = layout(own, work, cores, mode);
    const one = layout(own, work, 1, "batches").end;
    const other = layout(usual, work, cores, mode).end;
    this.domain = Math.max(one, layout(usual, work, 1, "batches").end);
    this.reference = !same ? { end: other, label: "with a second sync point" } : cores > 1 ? { end: one, label: "one core" } : null;
  }

  private openClock(now: number): void {
    this.lookAhead(true);
    this.clock = { start: now, length: Math.max(1, (this.timeline?.end ?? 1) * CLOCK_MS_PER_ROW), frame: this.runner.frame };
    this.scan = null;
  }

  advance(now: number): void {
    this.play(now);
    if (!this.run && this.scan && now >= this.scan.start + this.scan.length) this.scan = null;
  }

  private play(now: number): void {
    let guard = 400;
    if (this.run?.left === Infinity && now - this.run.due > 250) this.run.due = now;
    while (this.run && guard-- > 0) {
      const { run } = this;
      if (this.clock) {
        this.tickClock(this.clock, run, now);
        return;
      }
      if (now < run.due) return;
      if (run.pace === "fast") this.fastFrame(run, now);
      else if (this.runner.syncing) this.applyOne(run);
      else if (run.left <= 0) this.run = null;
      else this.begin(run);
    }
  }

  private fastFrame(run: Run, now: number): void {
    if (this.runner.frame >= run.until) {
      this.run = null;
      return;
    }
    if (now - run.due > FRAME_MS * 1.5) run.due = now;
    this.scan = null;
    this.wholeFrame(now);
    run.due += FRAME_MS;
  }

  private wholeFrame(at: number): void {
    const { runner } = this;
    const { frame } = runner;
    do {
      const step = runner.next;
      if (step?.kind === "sync") {
        runner.openSync();
        while (runner.syncing) this.applied(runner.applyNext(), at, 400);
      } else {
        runner.step();
        if (step?.kind === "system") this.ledger?.systemRan(runner, step.system.name);
      }
    } while (runner.frame === frame);
    this.ledger?.closeFrame();
    this.hooks.moved();
    this.lookAhead();
  }

  private applied(e: Effect | null, at: number, length: number): void {
    if (!e) return;
    if (e.done) this.ledger?.applied(e.command);
    this.hooks.effect(e, at, length);
  }

  private begin(run: Run): void {
    const { runner } = this;
    const step = runner.next!;
    if (runner.cursor === 0) this.lookAhead(true);
    const whole = runner.plan.steps.length - 1 === runner.cursor;
    if (step.kind === "system") {
      runner.step();
      this.ledger?.systemRan(runner, step.system.name);
      const length = scanLength(runner.ran.get(step.system.name)?.rows ?? 0, run.pace);
      this.scan = { system: step.system, start: run.due, length };
      run.due += length + (run.pace === "step" ? 260 : 60);
      run.left--;
    } else {
      this.scan = null;
      const open = runner.openSync();
      run.due += run.pace === "step" ? 280 : 90;
      if (!open.queue.length) {
        run.left--;
        if (whole) this.ledger?.closeFrame();
      }
    }
    this.hooks.moved();
  }

  private applyOne(run: Run): void {
    const { runner } = this;
    const open = runner.syncing!;
    const at = run.due;
    const mine = open.queue[open.at]?.command.entity === this.followed && this.followed !== null;
    const gap = commandGap(open.queue.length, run.pace);
    const length = mine ? (run.pace === "step" ? 1250 : 700) : Math.max(run.pace === "step" ? 460 : 300, gap * 2);
    this.applied(runner.applyNext(), at, length);
    run.due += mine ? length + 120 : gap;
    if (!runner.syncing) {
      run.left--;
      run.due += mine ? 0 : length * 0.8;
      if (runner.cursor === 0) this.ledger?.closeFrame();
    }
    this.hooks.moved();
  }

  private tickClock(clock: Clock, run: Run, now: number): void {
    const { runner } = this;
    this.catchUp(clock, now);
    if (now < clock.start + clock.length) return;
    while (runner.frame === clock.frame) this.silent();
    this.ledger?.closeFrame();
    this.hooks.moved();
    this.clock = null;
    run.left -= runner.plan.steps.length;
    if (run.left <= 0) this.run = null;
    else this.openClock(now + 350);
  }

  private catchUp(clock: Clock, now: number): void {
    const { runner, timeline } = this;
    if (!timeline) return;
    const t = this.clockAt(now);
    const { steps } = runner.plan;
    const begun = (from: number): boolean => steps.slice(from).some((s) => s.kind === "system" && timeline.bars.some((b) => b.system === s.system && b.start <= t));
    while (runner.frame === clock.frame) {
      const step = steps[runner.cursor]!;
      if (step.kind === "system") {
        if (!begun(runner.cursor)) return;
        runner.step();
        this.ledger?.systemRan(runner, step.system.name);
      } else {
        const wall = timeline.walls.find((w) => w.step === runner.cursor);
        if (!wall || wall.start > t) return;
        const open = runner.openSync();
        const due = Math.ceil(Math.min(1, (t - wall.start) / Math.max(1, wall.end - wall.start)) * open.queue.length);
        while (runner.syncing && runner.syncing.at < due) this.applied(runner.applyNext(), now, 420);
        if (runner.syncing) return;
      }
      this.hooks.moved();
    }
  }

  private silent(): void {
    const { runner } = this;
    const step = runner.next;
    if (runner.syncing || step?.kind === "sync") {
      runner.openSync();
      while (runner.syncing) {
        const e = runner.applyNext();
        if (e?.done) this.ledger?.applied(e.command);
      }
      return;
    }
    runner.step();
    if (step) this.ledger?.systemRan(runner, step.system.name);
  }

  perform(command: Command, now: number): Effect {
    const e = perform(this.runner.world, { system: "", command, by: null });
    this.applied(e, now, 1250);
    this.hooks.moved();
    return e;
  }

  finish(): void {
    const { run, runner, clock } = this;
    let left = run && run.pace !== "fast" && !clock && run.left !== Infinity ? run.left : 0;
    if (runner.syncing) {
      this.silent();
      left--;
    }
    if (clock) while (runner.frame === clock.frame) this.silent();
    for (; left > 0; left--) this.silent();
    if (run && run.until !== Infinity) {
      while (runner.frame < run.until) {
        this.silent();
        if (runner.cursor === 0) this.hooks.moved();
      }
    }
    this.run = null;
    this.scan = null;
    this.clock = null;
    this.hooks.moved();
    this.lookAhead();
  }
}
