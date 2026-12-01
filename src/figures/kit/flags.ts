import { useCallback, useSyncExternalStore } from "react";

type Listener = () => void;

interface FigureState {
  readonly flags: Readonly<Record<string, boolean>>;
  readonly focus: string | null;
}

interface Registry {
  states: Map<string, FigureState>;
  listeners: Map<string, Set<Listener>>;
}

const EMPTY: FigureState = { flags: {}, focus: null };
const KEY = Symbol.for("naikidev.figure-flags");

function registry(): Registry {
  const host = globalThis as typeof globalThis & { [KEY]?: Registry };
  host[KEY] ??= { states: new Map(), listeners: new Map() };
  return host[KEY];
}

export function getFigureState(figure: string): FigureState {
  return registry().states.get(figure) ?? EMPTY;
}

function update(figure: string, next: (state: FigureState) => FigureState): void {
  const { states, listeners } = registry();
  const before = getFigureState(figure);
  const after = next(before);
  if (after === before) return;
  states.set(figure, after);
  listeners.get(figure)?.forEach((listener) => listener());
}

export function subscribeFigure(figure: string, listener: Listener): () => void {
  const { listeners } = registry();
  const set = listeners.get(figure) ?? new Set<Listener>();
  listeners.set(figure, set);
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

export function setFlag(figure: string, flag: string, on: boolean): void {
  update(figure, (state) =>
    Boolean(state.flags[flag]) === on ? state : { ...state, flags: { ...state.flags, [flag]: on } },
  );
}

export function setOnlyFlag(figure: string, flag: string | null): void {
  update(figure, (state) => {
    const active = Object.keys(state.flags).filter((key) => state.flags[key]);
    if (flag === null ? active.length === 0 : active.length === 1 && active[0] === flag) return state;
    return { ...state, flags: flag === null ? {} : { [flag]: true } };
  });
}

export function setFocus(figure: string, part: string | null): void {
  update(figure, (state) => (state.focus === part ? state : { ...state, focus: part }));
}

export function useFigureState(figure: string): FigureState {
  const subscribe = useCallback((listener: Listener) => subscribeFigure(figure, listener), [figure]);
  const read = useCallback(() => getFigureState(figure), [figure]);
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export function useFlag(figure: string, flag: string): boolean {
  return Boolean(useFigureState(figure).flags[flag]);
}

export function useFocus(figure: string): string | null {
  return useFigureState(figure).focus;
}
