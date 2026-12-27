import { factoryFor, type Mistake } from "./broken.ts";
import { createLog, type Action, type Log, type StoreName } from "./log.ts";
import { show } from "./shot.ts";
import type { Store, Update } from "./store.ts";

export const FIGURE = "react-store";

export interface Counter {
  count: number;
  step: number;
}

export interface Profile {
  name: string;
}

export interface Rig {
  readonly mistake: Mistake | null;
  readonly counter: Store<Counter>;
  readonly profile: Store<Profile>;
  readonly log: Log;
}

const NAMES = ["Ada", "Linus", "Grace", "Ken"];
const SCRIPT: readonly Action[] = ["+1", "step", "+1", "same", "name", "+1"];

export const scriptFor = (mistake: Mistake | null): readonly Action[] =>
  mistake === "no-selector" ? [...SCRIPT.slice(0, -1), "step"] : SCRIPT;

export function createRig(mistake: Mistake | null): Rig {
  const create = factoryFor(mistake);
  const counter = create<Counter>({ count: 0, step: 1 });
  const profile = create<Profile>({ name: "Ada" });
  return { mistake, counter, profile, log: createLog({ counter: counter.getState, profile: profile.getState }) };
}

function apply<S extends object>(log: Log, name: StoreName, store: Store<S>, field: keyof S & string, update: Update<S>): void {
  const before = store.getState()[field];
  store.setState(update);
  const after = store.getState()[field];
  log.settle({ store: name, field, before: show(before), after: show(after), same: Object.is(before, after) });
}

export function perform({ counter, profile, log }: Rig, action: Action): void {
  if (action === "init") return;
  log.begin(action);
  if (action === "+1") apply(log, "counter", counter, "count", (s) => ({ count: s.count + s.step }));
  if (action === "step") apply(log, "counter", counter, "step", (s) => ({ step: s.step === 1 ? 2 : 1 }));
  if (action === "same") apply(log, "counter", counter, "count", (s) => ({ count: s.count }));
  if (action === "name") apply(log, "profile", profile, "name", (s) => ({ name: NAMES[(NAMES.indexOf(s.name) + 1) % NAMES.length] ?? "Ada" }));
}
