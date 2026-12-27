import type { HopOptions, RunContext, Tone } from "../kit/types";
import { World, type VariantId } from "./world";

export const NET = 380;
export const CALL = 180;
export const DB = 280;

export interface Run {
  readonly ctx: RunContext;
  readonly w: World;
  readonly tasks: Promise<void>[];
}

const worlds = new Map<VariantId, World>();

export function world(v: VariantId): World {
  let w = worlds.get(v);
  if (!w) {
    w = new World(v);
    worlds.set(v, w);
  }
  return w;
}

export function paint({ ctx, w }: Run): void {
  const tones = w.tones();
  for (const [piece, text] of Object.entries(w.marks())) ctx.mark(piece, text, tones[piece]);
}

export async function start(ctx: RunContext): Promise<Run> {
  await ctx.wait(0);
  const v = ctx.variant as VariantId;
  const w = new World(v);
  worlds.set(v, w);
  const run = { ctx, w, tasks: [] };
  paint(run);
  return run;
}

export const reply = (ms: number, carry?: string, tone?: Tone): HopOptions => ({ back: true, ms, carry, tone });
