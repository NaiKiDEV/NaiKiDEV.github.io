import type { Random } from "../../figures/kit/tape/random";
import type { Step } from "./sim";
import type { Paint } from "./types";

export type Moves = Generator<Step, void, void>;

function normal(random: Random): number {
  const u = Math.max(random(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

export const spread = (random: Random, median: number, sigma: number): number => median * Math.exp(sigma * normal(random));
export const jitter = (random: Random, value: number): number => value * (0.85 + random() * 0.3);

export const move = (from: string, to: string, dur: number, paint?: Paint, small = false): Step => ({ t: "move", from, to, dur, paint, small });
export const work = (at: string, dur: number, paint?: Paint): Step => ({ t: "work", at, dur, paint });
export const take = (pool: string, timeout: number): Step => ({ t: "take", pool, timeout });
export const give = (pool: string): Step => ({ t: "give", pool });

export function* roundTrip(from: string, to: string, out: number, back: number, paint: Paint, smallOut: boolean, smallBack: boolean): Moves {
  yield move(from, to, out, paint, smallOut);
  yield move(to, from, back, paint, smallBack);
}
