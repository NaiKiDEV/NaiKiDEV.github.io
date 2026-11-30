
import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import "./figures.css";

type State = { count: number; name: string };
type Listener = () => void;

interface Options {
  selectors: boolean;
  mutate: boolean;
  skipUnchanged: boolean;
}

function createDemoStore(initial: State, options: { current: Options }) {
  let state = initial;
  const listeners = new Set<Listener>();
  return {
    getState: () => state,
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setState(patch: Partial<State>) {
      const changed = (Object.keys(patch) as (keyof State)[]).some((k) => !Object.is(state[k], patch[k]));
      if (!changed && options.current.skipUnchanged) return;
      if (options.current.mutate) Object.assign(state, patch);
      else state = { ...state, ...patch };
      listeners.forEach((l) => l());
    },
  };
}

type DemoStore = ReturnType<typeof createDemoStore>;

function useStore<T>(store: DemoStore, selector: (s: State) => T): T {
  const read = () => selector(store.getState());
  return useSyncExternalStore(store.subscribe, read, read);
}

function Watched({ title, reads, value }: { title: string; reads: string; value: string }) {
  const renders = useRef(0);
  renders.current += 1;
  return (
    <div className="rc">
      <span key={renders.current} className="rc-flash" aria-hidden="true" />
      <span className="rc-title">{title}</span>
      <code className="rc-reads">{reads}</code>
      <span className="rc-value">{value}</span>
      <span className="rc-count">
        {renders.current} {renders.current === 1 ? "render" : "renders"}
      </span>
    </div>
  );
}

function CountView({ store, selectors }: { store: DemoStore; selectors: boolean }) {
  const count = useStore(store, (s) => (selectors ? s.count : s));
  const value = typeof count === "number" ? count : count.count;
  return <Watched title="Counter" reads={selectors ? "s => s.count" : "s => s"} value={String(value)} />;
}

function NameView({ store, selectors }: { store: DemoStore; selectors: boolean }) {
  const name = useStore(store, (s) => (selectors ? s.name : s));
  const value = typeof name === "string" ? name : name.name;
  return <Watched title="Greeting" reads={selectors ? "s => s.name" : "s => s"} value={`Hi, ${value}`} />;
}

function WholeView({ store }: { store: DemoStore }) {
  const state = useStore(store, (s) => s);
  return <Watched title="Debug panel" reads="s => s" value={JSON.stringify(state)} />;
}

function StoreView({ store }: { store: DemoStore }) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => store.subscribe(bump), [store]);
  return (
    <div className="rc-store">
      <span className="rc-title">Store</span>
      <code>{JSON.stringify(store.getState())}</code>
    </div>
  );
}

const NAMES = ["Ada", "Linus", "Grace", "Ken"];

export default function RenderFigure() {
  const [options, setOptions] = useState<Options>({ selectors: true, mutate: false, skipUnchanged: true });
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [store, setStore] = useState(() => createDemoStore({ count: 0, name: "Ada" }, optionsRef));

  const toggle = (key: keyof Options) => {
    setOptions((o) => ({ ...o, [key]: !o[key] }));
    setStore(createDemoStore({ count: 0, name: "Ada" }, optionsRef));
  };

  return (
    <figure className="fig glass">
      <div className="fig-controls">
        <button type="button" className="fig-button" onClick={() => store.setState({ count: store.getState().count + 1 })}>
          Count + 1
        </button>
        <button
          type="button"
          className="fig-button"
          onClick={() => {
            const next = NAMES[(NAMES.indexOf(store.getState().name) + 1) % NAMES.length];
            store.setState({ name: next });
          }}
        >
          Change name
        </button>
        <button type="button" className="fig-button" onClick={() => store.setState({ count: store.getState().count })}>
          Set count to the same value
        </button>
      </div>

      <StoreView store={store} />
      <div className="rc-row" key={JSON.stringify(options)}>
        <CountView store={store} selectors={options.selectors} />
        <NameView store={store} selectors={options.selectors} />
        <WholeView store={store} />
      </div>

      <fieldset className="fig-toggles">
        <legend>Mistakes to try</legend>
        <label>
          <input type="checkbox" checked={!options.selectors} onChange={() => toggle("selectors")} /> Drop the selectors
        </label>
        <label>
          <input type="checkbox" checked={options.mutate} onChange={() => toggle("mutate")} /> Change state in place
        </label>
        <label>
          <input type="checkbox" checked={!options.skipUnchanged} onChange={() => toggle("skipUnchanged")} /> Notify even when
          nothing changed
        </label>
      </fieldset>
    </figure>
  );
}
