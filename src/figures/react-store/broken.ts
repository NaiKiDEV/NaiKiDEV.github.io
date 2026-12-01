import { useSyncExternalStore } from "react";
import { createStore, type Listener, type Store } from "./store.ts";

export type Mistake = "mutate" | "shared-listeners" | "no-selector" | "new-object";

export const MISTAKES: readonly Mistake[] = ["mutate", "shared-listeners", "no-selector", "new-object"];

type Factory = <S extends object>(initial: S) => Store<S>;

function createMutatingStore<S extends object>(initial: S): Store<S> {
  const state = { ...initial };
  const listeners = new Set<Listener>();

  return {
    getState: () => state,
    setState(update) {
      const patch = typeof update === "function" ? update(state) : update;
      const changed = (Object.keys(patch) as (keyof S)[]).some((key) => !Object.is(state[key], patch[key]));
      if (!changed) return;
      Object.assign(state, patch);
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function sharedListenerFactory(): Factory {
  const listeners = new Set<Listener>();

  return <S extends object>(initial: S): Store<S> => {
    let state = initial;
    return {
      getState: () => state,
      setState(update) {
        const patch = typeof update === "function" ? update(state) : update;
        const changed = (Object.keys(patch) as (keyof S)[]).some((key) => !Object.is(state[key], patch[key]));
        if (!changed) return;
        state = { ...state, ...patch };
        listeners.forEach((listener) => listener());
      },
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
  };
}

export function factoryFor(mistake: Mistake | null): Factory {
  if (mistake === "mutate") return createMutatingStore;
  if (mistake === "shared-listeners") return sharedListenerFactory();
  return createStore;
}

export function useWholeStore<S>(store: Store<S>): S {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
