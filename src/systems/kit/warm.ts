import { createSim, type Sim } from "./sim";
import type { Snapshot, Stage, SystemDef } from "./types";

const WARM = 12;
const STEP = 0.25;
const READ_LAST = 2;
const KEPT = 4;

export type VariantName = "before" | "after";

export interface Warmed {
  sim: Sim;
  seen: Snapshot;
}

interface Batch extends Warmed {
  at: number;
}

export interface Warmer {
  want(stage: number, variant: VariantName): void;
  ready(stage: number, variant: VariantName): boolean;
  take(stage: number, variant: VariantName): Warmed;
  work(milliseconds: number): boolean;
}

const keyOf = (stage: number, variant: VariantName): string => `${stage}.${variant}`;

export function createWarmer<Setup>(def: SystemDef<Setup>): Warmer {
  const batches = new Map<string, Batch>();
  let wanted: string[] = [];

  function setupOf(stage: Stage<Setup>, variant: VariantName): Setup {
    return variant === "before" && stage.before ? stage.before.setup : stage.after.setup;
  }

  function batchFor(key: string): Batch {
    const known = batches.get(key);
    if (known) return known;
    const [index, variant] = key.split(".");
    const stage = def.stages[Number(index)];
    const sim = createSim(def.model.seed, def.model.pools);
    sim.setSources(def.model.sources(setupOf(stage, variant === "before" ? "before" : "after"), stage.people));
    const batch: Batch = { sim, seen: sim.snapshot(), at: 0 };
    batches.set(key, batch);
    for (const old of batches.keys()) if (batches.size > KEPT && !wanted.includes(old)) batches.delete(old);
    return batch;
  }

  function advance(batch: Batch): void {
    batch.sim.advance(STEP);
    if (batch.at > WARM - READ_LAST) batch.seen = batch.sim.snapshot();
    batch.at += STEP;
  }

  const done = (key: string): boolean => (batches.get(key)?.at ?? 0) >= WARM;

  return {
    want(stage, variant) {
      const key = keyOf(stage, variant);
      wanted = [key];
      const add = (i: number, v: VariantName): void => {
        const next = def.stages[i];
        if (next && (v === "after" || next.before)) wanted.push(keyOf(i, v));
      };
      if (variant === "before") add(stage, "after");
      add(stage + 1, def.stages[stage + 1]?.before ? "before" : "after");
      if (variant === "after") add(stage, "before");
    },
    ready: (stage, variant) => done(keyOf(stage, variant)),
    take(stage, variant) {
      const key = keyOf(stage, variant);
      const batch = batchFor(key);
      while (batch.at < WARM) advance(batch);
      batches.delete(key);
      wanted = wanted.filter((k) => k !== key);
      return batch;
    },
    work(milliseconds) {
      const until = performance.now() + milliseconds;
      for (const key of wanted) {
        if (done(key)) continue;
        const batch = batchFor(key);
        do advance(batch);
        while (batch.at < WARM && performance.now() < until);
        return true;
      }
      return false;
    },
  };
}
