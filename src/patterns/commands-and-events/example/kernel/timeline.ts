import {
  commandQueued,
  commandSettled,
  commandStarted,
  is,
  stateChanged,
  type Command,
  type Sealed,
  type StoreEvent,
} from "./store";

export interface Entry {
  readonly store: string;
  readonly event: StoreEvent;
  readonly at: number;
  readonly states: Readonly<Record<string, unknown>>;
  readonly waiting: Readonly<Record<string, number>>;
  readonly running: Readonly<Record<string, Command | null>>;
}

export type Stores = Readonly<Record<string, Sealed<unknown>>>;

export interface Timeline {
  connect(stores: Stores): void;
  initial(): Readonly<Record<string, unknown>>;
  entries(): readonly Entry[];
  subscribe(listener: () => void): () => void;
}

export function createTimeline(limit = 240): Timeline {
  const listeners = new Set<() => void>();
  let entries: readonly Entry[] = [];
  let states: Record<string, unknown> = {};
  let waiting: Record<string, number> = {};
  let running: Record<string, Command | null> = {};
  let initial: Readonly<Record<string, unknown>> = {};

  function record(store: string, e: StoreEvent) {
    const depth = waiting[store] ?? 0;
    if (is(e, stateChanged)) states = { ...states, [store]: e.data.next };
    if (is(e, commandQueued)) waiting = { ...waiting, [store]: depth + 1 };
    if (is(e, commandStarted)) {
      waiting = { ...waiting, [store]: depth - 1 };
      running = { ...running, [store]: e.data };
    }
    if (is(e, commandSettled)) running = { ...running, [store]: null };
    const at = performance.now();
    const entry = { store, event: e, at, states, waiting, running };
    entries = [...entries, entry].slice(-limit);
    listeners.forEach((listener) => listener());
  }

  return {
    connect(stores) {
      for (const [name, store] of Object.entries(stores)) {
        states = { ...states, [name]: store.state };
        waiting = { ...waiting, [name]: 0 };
        running = { ...running, [name]: null };
        store.subscribe((e) => record(name, e));
      }
      initial = states;
    },
    initial: () => initial,
    entries: () => entries,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
