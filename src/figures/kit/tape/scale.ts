export interface Scale {
  readonly left: number;
  readonly width: number;
  readonly duration: number;
}

const TICK_STEPS = [1000, 2000, 5000, 10000];
const TICK_MIN_PX = 40;

export const xAt = (scale: Scale, t: number) =>
  scale.left + (Math.max(0, Math.min(t, scale.duration)) / scale.duration) * scale.width;

export const timeAt = (scale: Scale, x: number) => ((x - scale.left) / Math.max(1, scale.width)) * scale.duration;

export const rightOf = (scale: Scale) => scale.left + scale.width;

export function ticksOf(scale: Scale): number[] {
  const step = TICK_STEPS.find((ms) => (ms / scale.duration) * scale.width >= TICK_MIN_PX) ?? TICK_STEPS[TICK_STEPS.length - 1];
  const out: number[] = [];
  for (let at = 0; at <= scale.duration; at += step) out.push(at);
  return out;
}

export function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}
