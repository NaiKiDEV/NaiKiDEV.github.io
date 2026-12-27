export interface Beat {
  readonly at: number;
  readonly shown: number;
}

const GAP_MS = 80;
const SHORT_GAP_MS = 28;
const LATE_MS = 900;
const VERY_LATE_MS = 1400;
const CATCH_UP = 0.7;

export function nextShown(last: Beat | null, at: number, waiting: boolean): number {
  if (!last) return at;
  const lag = last.shown - last.at;
  const gap = lag > LATE_MS ? SHORT_GAP_MS : GAP_MS;
  const wait = waiting ? (at - last.at) * (lag > VERY_LATE_MS ? CATCH_UP : 1) : 0;
  return Math.max(at, last.shown + Math.max(gap, wait));
}
