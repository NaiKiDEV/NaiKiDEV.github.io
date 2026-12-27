export type Ease = (t: number) => number;

export const CLOCK = "clock";

export const easeOut: Ease = (t) => 1 - (1 - t) ** 3;
export const easeInOut: Ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const linear: Ease = (t) => t;

interface Track {
  from: number;
  to: number;
  value: number;
  start: number;
  ms: number;
  delay: number;
  ease: Ease;
}

export interface MotionOptions {
  readonly from?: number;
  readonly delay?: number;
  readonly ease?: Ease;
}

export function prefersReduced(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export class Motion {
  private readonly tracks = new Map<string, Track>();
  private readonly reduced: boolean;

  constructor(reduced = prefersReduced()) {
    this.reduced = reduced;
  }

  get(key: string, fallback = 0): number {
    return this.tracks.get(key)?.value ?? fallback;
  }

  target(key: string, fallback = 0): number {
    return this.tracks.get(key)?.to ?? fallback;
  }

  set(key: string, value: number): void {
    this.tracks.set(key, { from: value, to: value, value, start: -1, ms: 0, delay: 0, ease: linear });
  }

  go(key: string, to: number, ms: number, options: MotionOptions = {}): void {
    const from = options.from ?? this.get(key, to);
    if (this.reduced || ms <= 0) {
      this.set(key, to);
      return;
    }
    if (from === to) {
      this.set(key, to);
      return;
    }
    this.tracks.set(key, { from, to, value: from, start: 0, ms, delay: options.delay ?? 0, ease: options.ease ?? easeInOut });
  }

  moving(key: string): boolean {
    return (this.tracks.get(key)?.start ?? -1) >= 0;
  }

  get busy(): boolean {
    for (const t of this.tracks.values()) if (t.start >= 0) return true;
    return false;
  }

  step(now: number): boolean {
    let moved = false;
    for (const t of this.tracks.values()) {
      if (t.start < 0) continue;
      moved = true;
      if (t.start === 0) t.start = now;
      const k = (now - t.start - t.delay) / t.ms;
      if (k >= 1) {
        t.value = t.to;
        t.start = -1;
      } else if (k > 0) t.value = t.from + (t.to - t.from) * t.ease(k);
    }
    return moved;
  }

  finish(): void {
    for (const t of this.tracks.values()) {
      t.value = t.to;
      t.start = -1;
    }
  }
}

export function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

export function span(t: number, from: number, to: number): number {
  return clamp01((t - from) / (to - from));
}
