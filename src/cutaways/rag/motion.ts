export type Ease = (t: number) => number;

export const linear: Ease = (t) => t;
export const easeOut: Ease = (t) => 1 - (1 - t) ** 3;
export const easeInOut: Ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

interface Track {
  from: number[];
  to: number[];
  start: number;
  span: number;
  ease: Ease;
  readonly now: number[];
}

export interface MoveOptions {
  readonly span?: number;
  readonly delay?: number;
  readonly ease?: Ease;
  readonly from?: readonly number[];
}

export const motionSettings = { still: false };

export class Motion {
  private readonly tracks = new Map<string, Track>();
  private last = 0;

  set(id: string, to: readonly number[], now: number, options: MoveOptions = {}): void {
    const track = this.tracks.get(id);
    const instant = motionSettings.still || (!track && !options.from);
    if (instant) {
      this.tracks.set(id, { from: [...to], to: [...to], start: 0, span: 0, ease: linear, now: [...to] });
      return;
    }
    if (track && !options.from && track.to.every((v, i) => v === to[i])) return;
    const from = options.from ? [...options.from] : [...this.at(id, now)];
    const span = options.span ?? 480;
    const start = now + (options.delay ?? 0);
    this.tracks.set(id, { from, to: [...to], start, span, ease: options.ease ?? easeInOut, now: [...from] });
    this.last = Math.max(this.last, start + span);
  }

  snap(id: string, to: readonly number[]): void {
    this.tracks.set(id, { from: [...to], to: [...to], start: 0, span: 0, ease: linear, now: [...to] });
  }

  at(id: string, now: number): readonly number[] {
    const t = this.tracks.get(id);
    if (!t) return [];
    const p = t.span <= 0 ? 1 : Math.max(0, Math.min(1, (now - t.start) / t.span));
    const e = p >= 1 ? 1 : t.ease(p);
    for (let i = 0; i < t.to.length; i++) t.now[i] = e === 1 ? t.to[i] : lerp(t.from[i], t.to[i], e);
    return t.now;
  }

  value(id: string, now: number, fallback = 0): number {
    return this.tracks.has(id) ? this.at(id, now)[0] : fallback;
  }

  has(id: string): boolean {
    return this.tracks.has(id);
  }

  drop(id: string): void {
    this.tracks.delete(id);
  }

  clear(): void {
    this.tracks.clear();
    this.last = 0;
  }

  busy(now: number): boolean {
    return now < this.last;
  }
}
