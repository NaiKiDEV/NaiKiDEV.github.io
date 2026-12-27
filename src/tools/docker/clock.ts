import type { Scene } from "./scene.ts";

export type Span = readonly [number, number];

export interface Beat {
  readonly look: number;
  readonly come: Span | null;
  readonly run: Span | null;
  readonly land: number;
  readonly keep: Span | null;
}

export interface Clock {
  readonly cause: Span | null;
  readonly beats: ReadonlyMap<number, Beat>;
  readonly looked: number;
  readonly start: number;
  readonly rate: number;
  readonly stop: number;
  readonly end: number;
}

const CAUSE = 520;
const LOOK = 90;
const QUICK = 35;
const COME = 460;
const KEEP = 420;
const FLIGHT = 520;
const RATE = 60;
const LONGEST = 4200;
const HOLD = 80;

export function clockOf(scene: Scene): Clock {
  const { plan } = scene;
  const input = [...scene.layers.values()].some((l) => l.changed.length > 0) || scene.images.some((i) => i.moved && !i.pinned);
  const cause: Span | null = input ? [120, 120 + CAUSE] : null;
  const first = cause ? cause[1] : 160;
  const looks = new Map<number, number>();
  let looked = first;
  for (const [i, layer] of scene.layers) {
    const step = plan.steps[i];
    const before = step ? looks.get(step.parent) : undefined;
    const waited = Math.max(0, ...(step?.waits ?? []).map((w) => looks.get(w) ?? 0));
    const quick = layer.fate === "made" && !layer.first;
    const at = Math.max(before === undefined ? first : before + (quick ? QUICK : LOOK), waited);
    looks.set(i, at);
    looked = Math.max(looked, at);
  }
  looked += 200;
  const start = looked + ([...scene.layers.values()].some((l) => l.fate === "cached") ? COME + HOLD : HOLD);
  const rate = plan.wall * RATE > LONGEST ? LONGEST / plan.wall : RATE;
  const beats = new Map<number, Beat>();
  let end = start;
  for (const [i, layer] of scene.layers) {
    const step = plan.steps[i];
    const look = looks.get(i) ?? first;
    let come: Span | null = null;
    let run: Span | null = null;
    let keep: Span | null = null;
    let land = Infinity;
    if (layer.fate === "cached") {
      come = [looked, looked + COME];
      land = come[1];
    } else if (layer.fate === "made" && step) {
      run = [start + step.start * rate, start + (step.start + step.seconds) * rate];
      const flies = layer.takes.length > 0 || layer.marks.some((m) => m.input >= 0);
      land = Math.max(run[1], run[0] + (flies ? FLIGHT : 140));
      keep = [land, land + KEEP];
    } else if (layer.fate === "shared" && step) {
      land = beats.get(step.same)?.land ?? looked;
    }
    if (land !== Infinity) end = Math.max(end, keep ? keep[1] : land);
    beats.set(i, { look, come, run, land, keep });
  }
  return { cause, beats, looked, start, rate, stop: start + plan.wall * rate, end };
}

export function part(span: Span, t: number): number {
  if (t <= span[0]) return 0;
  if (t >= span[1]) return 1;
  return (t - span[0]) / (span[1] - span[0]);
}

export function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

export function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}

export function axisOf(seconds: number, room: number): { readonly max: number; readonly step: number } {
  const steps = [1, 2, 5, 10, 20, 30, 60, 120, 300, 600, 1200];
  const max = Math.max(5, seconds * 1.04);
  const step = steps.find((s) => (s / max) * room >= 44) ?? Math.ceil(max / 4);
  return { max, step };
}
