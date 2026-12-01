import { useRef, useSyncExternalStore } from "react";

type Listener = () => void;
type Update<S> = Partial<S> | ((state: S) => Partial<S>);

interface Store<S> {
  getState(): S;
  setState(update: Update<S>): void;
  subscribe(listener: Listener): () => void;
}

function createStore<S extends object>(initial: S): Store<S> {
  let state = initial;
  const listeners = new Set<Listener>();

  return {
    getState: () => state,
    setState(update) {
      const patch = typeof update === "function" ? update(state) : update;
      const changed = (Object.keys(patch) as (keyof S)[]).some(
        (key) => !Object.is(state[key], patch[key]),
      );
      if (!changed) return;
      state = { ...state, ...patch };
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function useStore<S, T>(store: Store<S>, selector: (state: S) => T): T {
  const read = () => selector(store.getState());
  return useSyncExternalStore(store.subscribe, read, read);
}

function shallowEqual<T extends object>(a: T, b: T): boolean {
  const keys = Object.keys(a) as (keyof T)[];
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.is(a[key], b[key]))
  );
}

function useStoreShallow<S, T extends object>(
  store: Store<S>,
  selector: (state: S) => T,
): T {
  const cache = useRef<T | null>(null);
  const read = () => {
    const next = selector(store.getState());
    if (cache.current && shallowEqual(cache.current, next)) return cache.current;
    cache.current = next;
    return next;
  };
  return useSyncExternalStore(store.subscribe, read, read);
}

export {
  createStore,
  shallowEqual,
  useStore,
  useStoreShallow,
  type Listener,
  type Store,
  type Update,
};
