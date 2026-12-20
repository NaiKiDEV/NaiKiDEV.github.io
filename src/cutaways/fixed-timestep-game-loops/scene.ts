export const W = 16;
export const H = 9;
export const GRAVITY = -18;
export const BALL_R = 0.4;
export const PUCK_R = 0.22;
export const WALL_X0 = 10.94;
export const WALL_X1 = 11.06;
export const ANCHOR_X = 13.5;
export const ANCHOR_Y = H;
export const REST = 3.4;
export const STIFFNESS = 160;
export const WEIGHT_W = 0.8;
export const WEIGHT_H = 0.6;
const WEIGHT_TOP = ANCHOR_Y - 0.5;
const WEIGHT_BOUNCE = 0.6;

export interface State {
  readonly bx: number;
  readonly by: number;
  readonly bvx: number;
  readonly bvy: number;
  readonly px: number;
  readonly pvx: number;
  readonly wy: number;
  readonly wvy: number;
}

export function initial(): State {
  return { bx: 2.2, by: 6.6, bvx: 4.2, bvy: 0, px: 3.4, pvx: 14, wy: 3.9, wvy: 0 };
}

function across(prev: number, x: number, v: number, r: number): [number, number] {
  let nx = x;
  let nv = v;
  if (nx < r) {
    nx = r + (r - nx);
    nv = Math.abs(nv);
  }
  if (nx > W - r) {
    nx = W - r - (nx - (W - r));
    nv = -Math.abs(nv);
  }
  const lo = WALL_X0 - r;
  const hi = WALL_X1 + r;
  if (nx > lo && nx < hi) {
    if (prev <= (WALL_X0 + WALL_X1) / 2) {
      nx = lo - (nx - lo);
      nv = -Math.abs(nv);
    } else {
      nx = hi + (hi - nx);
      nv = Math.abs(nv);
    }
  }
  return [Math.min(W - r, Math.max(r, nx)), nv];
}

export function step(s: State, dt: number): State {
  const bvy = s.bvy + GRAVITY * dt;
  let by = s.by + bvy * dt;
  let nbvy = bvy;
  if (by < BALL_R) {
    by = BALL_R + (BALL_R - by);
    nbvy = Math.abs(nbvy);
  }
  if (by > H - BALL_R) {
    by = H - BALL_R - (by - (H - BALL_R));
    nbvy = -Math.abs(nbvy);
  }
  by = Math.min(H - BALL_R, Math.max(BALL_R, by));
  const [bx, bvx] = across(s.bx, s.bx + s.bvx * dt, s.bvx, BALL_R);

  const [px, pvx] = across(s.px, s.px + s.pvx * dt, s.pvx, PUCK_R);

  const length = ANCHOR_Y - (s.wy + WEIGHT_H / 2);
  const wvy = s.wvy + (GRAVITY + STIFFNESS * (length - REST)) * dt;
  let wy = s.wy + wvy * dt;
  let nwvy = wvy;
  if (wy - WEIGHT_H / 2 < 0) {
    wy = WEIGHT_H / 2;
    nwvy = Math.abs(nwvy) * WEIGHT_BOUNCE;
  }
  if (wy + WEIGHT_H / 2 > WEIGHT_TOP) {
    wy = WEIGHT_TOP - WEIGHT_H / 2;
    nwvy = -Math.abs(nwvy) * WEIGHT_BOUNCE;
  }

  return { bx, by, bvx, bvy: nbvy, px, pvx, wy, wvy: nwvy };
}

export function blend(a: State, b: State, f: number): State {
  const mix = (x: number, y: number): number => x + (y - x) * f;
  return {
    bx: mix(a.bx, b.bx),
    by: mix(a.by, b.by),
    bvx: mix(a.bvx, b.bvx),
    bvy: mix(a.bvy, b.bvy),
    px: mix(a.px, b.px),
    pvx: mix(a.pvx, b.pvx),
    wy: mix(a.wy, b.wy),
    wvy: mix(a.wvy, b.wvy),
  };
}

export function predict(s: State, seconds: number): State {
  return { ...s, bx: s.bx + s.bvx * seconds, by: s.by + s.bvy * seconds, px: s.px + s.pvx * seconds, wy: s.wy + s.wvy * seconds };
}

export function hash(s: State): string {
  const values = new Float64Array([s.bx, s.by, s.bvx, s.bvy, s.px, s.pvx, s.wy, s.wvy]);
  const bytes = new Uint8Array(values.buffer);
  let h = 0x811c9dc5;
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function side(x: number): "left" | "right" {
  return x <= (WALL_X0 + WALL_X1) / 2 ? "left" : "right";
}
