import { factoryFor, type Mistake } from "./broken.ts";
import { createLog, type Action, type Log } from "./log.ts";
import type { Store } from "./store.ts";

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

export const SCRIPT: readonly Action[] = ["+1", "step", "+1", "same", "name", "+1"];

export function show(value: unknown): string {
  if (typeof value === "object" && value !== null) {
    return `{ ${Object.entries(value)
      .map(([key, field]) => `${key}: ${show(field)}`)
      .join(", ")} }`;
  }
  return JSON.stringify(value);
}

export function createRig(mistake: Mistake | null): Rig {
  const create = factoryFor(mistake);
  const counter = create<Counter>({ count: 0, step: 1 });
  const profile = create<Profile>({ name: "Ada" });
  const log = createLog(() => [`counter ${show(counter.getState())}`, `profile ${show(profile.getState())}`]);
  return { mistake, counter, profile, log };
}

const increment = (counter: Store<Counter>) => counter.setState((s) => ({ count: s.count + s.step }));

export function perform({ counter, profile, log }: Rig, action: Action): void {
  if (action === "init") return;
  log.begin(action);
  if (action === "+1") increment(counter);
  if (action === "step") counter.setState((s) => ({ step: s.step === 1 ? 2 : 1 }));
  if (action === "same") counter.setState((s) => ({ count: s.count }));
  if (action === "name") profile.setState((s) => ({ name: NAMES[(NAMES.indexOf(s.name) + 1) % NAMES.length] }));
}
