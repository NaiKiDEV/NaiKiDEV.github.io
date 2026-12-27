import { memo, useRef, useState, type ComponentType } from "react";
import { shallowEqual, useStore, useStoreShallow, type Store } from "./store.ts";
import { useWholeStore, type Mistake } from "./broken.ts";
import { watched, type Log, type Row } from "./log.ts";
import type { Counter, Rig } from "./rig.ts";
import { show } from "./shot.ts";

interface RowProps {
  readonly rig: Rig;
}

interface Line {
  readonly row: Row;
  readonly name: string;
  readonly part: string | null;
  readonly View: ComponentType<RowProps>;
}

interface Valve {
  state: Counter | null;
  reads: number;
  last: Counter | null;
}

const READ_LIMIT = 60;

function useWatched<S>(store: Store<S>, log: Log, row: Row): Store<S> {
  const [proxy] = useState(() => watched(store, () => log.wake(row)));
  return proxy;
}

function CountSelected({ rig }: RowProps) {
  const { log } = rig;
  log.render("count");
  const count = useStore(useWatched(rig.counter, log, "count"), (s) => {
    log.read("count", s.count);
    return s.count;
  });
  log.hold("count", count);
  return <li>Count {show(count)}</li>;
}

function CountWhole({ rig }: RowProps) {
  const { log } = rig;
  log.render("count");
  const store = useWatched(rig.counter, log, "count");
  const [seen] = useState(() => reading(store, (state) => log.read("count", state, "count")));
  const state = useWholeStore(seen);
  log.hold("count", state, "count");
  return <li>Count {show(state.count)}</li>;
}

function PairShallow({ rig }: RowProps) {
  const { log } = rig;
  log.render("pair");
  const kept = useRef<Counter | null>(null);
  const pair = useStoreShallow(useWatched(rig.counter, log, "pair"), (s) => {
    const next = { count: s.count, step: s.step };
    if (!kept.current || !shallowEqual(kept.current, next)) kept.current = next;
    log.read("pair", kept.current);
    return next;
  });
  log.hold("pair", pair);
  return <li>Pair {show(pair)}</li>;
}

function PairFresh({ rig }: RowProps) {
  const { log } = rig;
  log.render("pair");
  const valve = useRef<Valve>({ state: null, reads: 0, last: null });
  const pair = useStore(useWatched(rig.counter, log, "pair"), (s) => {
    const current = valve.current;
    if (s !== current.state) {
      current.state = s;
      current.reads = 0;
    }
    current.reads += 1;
    if (current.reads > READ_LIMIT && current.last) {
      log.cap("pair");
      return current.last;
    }
    current.last = { count: s.count, step: s.step };
    log.read("pair", current.last);
    return current.last;
  });
  log.hold("pair", pair);
  return <li>Pair {show(pair)}</li>;
}

function Whole({ rig }: RowProps) {
  const { log } = rig;
  log.render("whole");
  const state = useStore(useWatched(rig.counter, log, "whole"), (s) => {
    log.read("whole", s);
    return s;
  });
  log.hold("whole", state);
  return <li>Debug {show(state)}</li>;
}

function NameSelected({ rig }: RowProps) {
  const { log } = rig;
  log.render("name");
  const name = useStore(useWatched(rig.profile, log, "name"), (s) => {
    log.read("name", s.name);
    return s.name;
  });
  log.hold("name", name);
  return <li>Name {show(name)}</li>;
}

function NameWhole({ rig }: RowProps) {
  const { log } = rig;
  log.render("name");
  const store = useWatched(rig.profile, log, "name");
  const [seen] = useState(() => reading(store, (state) => log.read("name", state, "name")));
  const state = useWholeStore(seen);
  log.hold("name", state, "name");
  return <li>Name {show(state.name)}</li>;
}

function reading<S>(store: Store<S>, onRead: (state: S) => void): Store<S> {
  return {
    ...store,
    getState: () => {
      const state = store.getState();
      onRead(state);
      return state;
    },
  };
}

const CountRow = memo(function CountRow({ rig }: RowProps) {
  return rig.mistake === "no-selector" ? <CountWhole rig={rig} /> : <CountSelected rig={rig} />;
});

const PairRow = memo(function PairRow({ rig }: RowProps) {
  return rig.mistake === "new-object" ? <PairFresh rig={rig} /> : <PairShallow rig={rig} />;
});

const NameRow = memo(function NameRow({ rig }: RowProps) {
  return rig.mistake === "no-selector" ? <NameWhole rig={rig} /> : <NameSelected rig={rig} />;
});

export const LINES: readonly Line[] = [
  { row: "count", name: "Count", part: "count", View: CountRow },
  { row: "pair", name: "Pair", part: "shallow", View: PairRow },
  { row: "whole", name: "Debug", part: "copy", View: memo(Whole) },
  { row: "name", name: "Name", part: null, View: NameRow },
];

const READS: Readonly<Record<Row, string>> = {
  count: "s => s.count",
  pair: "useStoreShallow",
  whole: "s => s",
  name: "s => s.name",
};

export function readsOf(row: Row, mistake: Mistake | null): string {
  if (mistake === "no-selector" && (row === "count" || row === "name")) return "no selector";
  if (mistake === "new-object" && row === "pair") return "s => ({ count, step })";
  return READS[row];
}
