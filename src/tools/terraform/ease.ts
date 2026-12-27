export function clamp(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function out(p: number): number {
  return 1 - (1 - p) ** 3;
}

export function inOut(p: number): number {
  return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
}

export function mix(a: number, b: number, p: number): number {
  return a + (b - a) * p;
}
