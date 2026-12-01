import { memo, useRef, useState } from "react";
import { useStore, useStoreShallow, type Store } from "./store.ts";
import { useWholeStore } from "./broken.ts";
import { watched, type Log, type Row } from "./log.ts";
import { show, type Counter, type Rig } from "./rig.ts";

interface RowProps {
  readonly rig: Rig;
}

interface HeadProps {
  readonly name: string;
  readonly reads: string;
  readonly value: string;
}

const READ_LIMIT = 60;

function Head({ name, reads, value }: HeadProps) {
  return (
    <span className="rs-head">
      <span className="rs-name">{name}</span>
      <code className="rs-reads">{reads}</code>
      <code className="rs-value">{value}</code>
    </span>
  );
}

function useWatched<S>(store: Store<S>, log: Log, row: Row): Store<S> {
  const [proxy] = useState(() => watched(store, () => log.wake(row)));
  return proxy;
}

function CountSelected({ rig }: RowProps) {
  rig.log.render("count");
  const store = useWatched(rig.counter, rig.log, "count");
  const count = useStore(store, (s) => s.count);
  return <Head name="Count" reads="s => s.count" value={show(count)} />;
}

function CountWhole({ rig }: RowProps) {
  rig.log.render("count");
  const store = useWatched(rig.counter, rig.log, "count");
  const { count } = useWholeStore(store);
  return <Head name="Count" reads="no selector" value={show(count)} />;
}

function PairShallow({ rig }: RowProps) {
  rig.log.render("pair");
  const store = useWatched(rig.counter, rig.log, "pair");
  const pair = useStoreShallow(store, (s) => ({ count: s.count, step: s.step }));
  return <Head name="Pair" reads="useStoreShallow" value={show(pair)} />;
}

interface Valve {
  state: Counter | null;
  reads: number;
  last: Counter | null;
}

function PairFresh({ rig }: RowProps) {
  rig.log.render("pair");
  const store = useWatched(rig.counter, rig.log, "pair");
  const valve = useRef<Valve>({ state: null, reads: 0, last: null });
  const pair = useStore(store, (s) => {
    const current = valve.current;
    if (s !== current.state) {
      current.state = s;
      current.reads = 0;
    }
    current.reads += 1;
    if (current.reads > READ_LIMIT && current.last) {
      rig.log.cap("pair");
      return current.last;
    }
    current.last = { count: s.count, step: s.step };
    return current.last;
  });
  return <Head name="Pair" reads="s => ({ count, step })" value={show(pair)} />;
}

function Whole({ rig }: RowProps) {
  rig.log.render("whole");
  const store = useWatched(rig.counter, rig.log, "whole");
  const state = useStore(store, (s) => s);
  return <Head name="Debug" reads="s => s" value={show(state)} />;
}

function NameSelected({ rig }: RowProps) {
  rig.log.render("name");
  const store = useWatched(rig.profile, rig.log, "name");
  const name = useStore(store, (s) => s.name);
  return <Head name="Name" reads="s => s.name" value={show(name)} />;
}

function NameWhole({ rig }: RowProps) {
  rig.log.render("name");
  const store = useWatched(rig.profile, rig.log, "name");
  const { name } = useWholeStore(store);
  return <Head name="Name" reads="no selector" value={show(name)} />;
}

export const CountRow = memo(function CountRow({ rig }: RowProps) {
  return rig.mistake === "no-selector" ? <CountWhole rig={rig} /> : <CountSelected rig={rig} />;
});

export const PairRow = memo(function PairRow({ rig }: RowProps) {
  return rig.mistake === "new-object" ? <PairFresh rig={rig} /> : <PairShallow rig={rig} />;
});

export const WholeRow = memo(Whole);

export const NameRow = memo(function NameRow({ rig }: RowProps) {
  return rig.mistake === "no-selector" ? <NameWhole rig={rig} /> : <NameSelected rig={rig} />;
});
