import { linear, type Motion } from "../../shaders/motion.ts";
import { stepAt, type Step, type TraceLog, type TracedRay } from "../trace.ts";
import type { Scene } from "./kit.ts";

const WALK = "walk";
const LONGEST_MS = 3600;
const SHORTEST_MS = 1500;
const STEP_MS = 22;

export class Playback {
  log: TraceLog | null = null;
  own = 0;
  held = false;
  private range: readonly [number, number] = [0, 0];
  private readonly motion: Motion;
  private readonly scope: () => Scene["scope"];

  constructor(motion: Motion, scope: () => Scene["scope"]) {
    this.motion = motion;
    this.scope = scope;
  }

  get total(): number {
    return this.log?.total ?? 0;
  }

  get clock(): number {
    return this.motion.get(WALK, this.total);
  }

  get step(): number {
    return this.log ? stepAt(this.log, this.clock) : 0;
  }

  get from(): number {
    return this.range[0];
  }

  get to(): number {
    return this.range[1];
  }

  get walking(): boolean {
    return this.motion.moving(WALK);
  }

  get ray(): TracedRay | null {
    return this.log?.rays[Math.min(this.own, this.log.rays.length - 1)] ?? null;
  }

  begin(ms: number, delay = 0, scope: Scene["scope"] = this.scope()): void {
    const { log } = this;
    if (!log) return;
    this.held = false;
    this.range = this.span(scope);
    const from = this.start(this.range[0]);
    this.motion.set(WALK, from);
    this.motion.go(WALK, this.start(this.range[1]), ms, { from, delay, ease: linear });
  }

  enter(delay: number): void {
    const [first, last] = this.span(this.scope());
    const weight = this.start(last) - this.start(first);
    this.begin(Math.min(LONGEST_MS, Math.max(SHORTEST_MS, weight * STEP_MS)), delay);
  }

  settle(): void {
    this.held = false;
    this.range = [0, this.log?.steps.length ?? 0];
    this.motion.set(WALK, this.total);
  }

  hold(index: number): Step | null {
    const { log } = this;
    const s = log?.steps[Math.min(log.steps.length - 1, Math.max(0, index))];
    if (!s) return null;
    this.own = s.ray;
    this.range = this.span(this.scope());
    this.held = true;
    this.motion.set(WALK, this.start(s.index) + 0.01);
    return s;
  }

  next(by: number): number | "end" | null {
    const [first, last] = this.held ? this.range : this.span(this.scope());
    const at = this.held ? this.step - 1 + by : by > 0 ? first : last - 1;
    if (!this.log || at < first) return null;
    return at >= last ? "end" : at;
  }

  private span(scope: Scene["scope"]): readonly [number, number] {
    const { ray } = this;
    return scope === "all" || !ray ? [0, this.log?.steps.length ?? 0] : [ray.first, ray.last];
  }

  private start(step: number): number {
    return this.log?.starts[step] ?? this.total;
  }
}
