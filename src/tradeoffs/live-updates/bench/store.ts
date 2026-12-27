import { useSyncExternalStore } from "react";
import type { Conditions } from "../model/plan.ts";
import { OPTION_IDS, runAll, type OptionId, type Run } from "../model/run.ts";
import { laneOf, type Lane } from "./lane.ts";

export interface BenchState {
  readonly conditions: Conditions;
  readonly seed: number;
  readonly run: Run | null;
  readonly shown: Conditions;
  readonly lanes: Readonly<Record<OptionId, Lane>> | null;
}

const START: Conditions = { rate: "steady", network: "steady", path: "direct", tab: "front" };
const INITIAL: BenchState = { conditions: START, seed: 7, run: null, shown: START, lanes: null };

let state = INITIAL;
let asked = 0;
const listeners = new Set<() => void>();

function put(next: Partial<BenchState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

async function simulate(): Promise<void> {
  asked += 1;
  const turn = asked;
  const { conditions, seed } = state;
  const run = await runAll(conditions, seed);
  if (turn !== asked) return;
  const lanes = Object.fromEntries(OPTION_IDS.map((id) => [id, laneOf(run.traces[id], run.plan)])) as Record<OptionId, Lane>;
  put({ run, lanes, shown: conditions });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (asked === 0) void simulate();
  return () => listeners.delete(listener);
}

export function setCondition<K extends keyof Conditions>(key: K, value: Conditions[K]): void {
  if (state.conditions[key] === value) return;
  put({ conditions: { ...state.conditions, [key]: value } });
  void simulate();
}

const nextSeed = (seed: number) => ((Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) % 9000) + 1000;

export function newSeed(): void {
  put({ seed: nextSeed(state.seed) });
  void simulate();
}

export function useBench(): BenchState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => INITIAL,
  );
}
