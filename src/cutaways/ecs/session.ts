import type { Entity } from "./entity.ts";
import type { EcsPreset } from "./preset.ts";
import { C, SYSTEMS, createScene, pick, pickRecorded, type Pick, type RecordedPick } from "./scene.ts";
import { INPUT, type Runner } from "./schedule.ts";

export interface Prepared {
  readonly runner: Runner;
  readonly selected: Entity | null;
  readonly left: number;
  readonly until: number;
}

const EVERY = 25;
const RECORDED: ReadonlySet<string> = new Set<RecordedPick>(["igniting", "expiring", "spawned", "cooling"]);

export function select(runner: Runner, what: Pick | RecordedPick): Entity | null {
  return RECORDED.has(what) ? pickRecorded(runner, what as RecordedPick) : pick(runner.world, what as Pick);
}

export class Tape {
  private readonly seed: number;
  private readonly reels = new Map<string, Map<number, Runner>>();

  constructor(seed: number) {
    this.seed = seed;
  }

  private reel(p: EcsPreset): Map<number, Runner> {
    const seed = p.seed ?? this.seed;
    const key = JSON.stringify([p.storage ?? "archetype", p.systems ?? null, p.sees ?? null, seed]);
    let reel = this.reels.get(key);
    if (!reel) {
      const runner = createScene(p.storage ?? "archetype", seed);
      runner.configure(p.systems ?? SYSTEMS.map((s) => s.name), p.sees ?? {});
      runner.tracing = false;
      reel = new Map([[0, runner]]);
      this.reels.set(key, reel);
    }
    return reel;
  }

  *reach(p: EcsPreset, frame: number): Generator<undefined, Runner> {
    const reel = this.reel(p);
    const from = Math.max(...[...reel.keys()].filter((f) => f <= frame));
    const runner = reel.get(from)!.fork();
    while (runner.frame < frame) {
      runner.stepFrame();
      if (runner.frame % EVERY === 0 && !reel.has(runner.frame)) reel.set(runner.frame, runner.fork());
      yield;
    }
    return runner;
  }

  private coming(runner: Runner, p: EcsPreset): Entity | null {
    if (!p.back || !RECORDED.has(p.select!)) return null;
    const ahead = runner.fork();
    for (let i = 0; i < p.back; i++) ahead.step();
    return select(ahead, p.select!);
  }

  *prepare(p: EcsPreset): Generator<undefined, Prepared> {
    const steps = this.reel(p).get(0)!.plan.steps.length;
    const at = Math.max(0, p.frame * steps + (p.step ?? 0) - (p.back ?? 0));
    const frame = Math.min(Math.floor(at / steps), p.pickAt ?? Infinity);
    const runner = yield* this.reach(p, Math.max(0, frame - 1));
    runner.tracing = true;
    if (frame > 0) runner.stepFrame();
    let selected = p.select && p.pickAt !== undefined ? select(runner, p.select) : null;
    if (p.live) return { runner, selected, left: 0, until: p.frame };
    while (runner.frame * steps + runner.cursor < at) {
      runner.step();
      if (runner.cursor === 0) yield;
    }
    if (p.select && p.pickAt === undefined) selected = select(runner, p.select) ?? this.coming(runner, p);
    if (p.despawn && selected !== null) runner.buffer(INPUT).despawn(selected);
    return { runner, selected, left: p.back ?? 0, until: runner.frame };
  }
}

export function finish<T>(work: Generator<undefined, T>): T {
  for (;;) {
    const r = work.next();
    if (r.done) return r.value;
  }
}

export function settle(p: EcsPreset, seed = 7): { runner: Runner; selected: Entity | null } {
  const { runner, selected, left, until } = finish(new Tape(seed).prepare(p));
  for (let i = 0; i < left; i++) runner.step();
  while (runner.frame < until) runner.stepFrame();
  return { runner, selected };
}

export function countKinds(runner: Runner): { units: number; burning: number; hot: number; cooled: number; emitters: number } {
  const out = { units: 0, burning: 0, hot: 0, cooled: 0, emitters: 0 };
  const { storage } = runner.world;
  for (const e of runner.world.live()) {
    if (storage.has(e, C.Burning)) out.burning++;
    else if (storage.has(e, C.Health)) out.units++;
    else if (storage.has(e, C.Hot)) out.hot++;
    else if (storage.has(e, C.Lifetime)) out.cooled++;
    else if (storage.has(e, C.Emitter)) out.emitters++;
  }
  return out;
}
