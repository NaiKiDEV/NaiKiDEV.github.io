import { useLayoutEffect, useRef, useSyncExternalStore } from "react";

export interface Head {
  read(): number;
  set(t: number): void;
  moving(): boolean;
  setMoving(on: boolean): void;
  subscribe(listener: () => void): () => void;
}

const FRESH = 350;

export function createHead(start = 0): Head {
  let t = start;
  let moving = false;
  const listeners = new Set<() => void>();
  return {
    read: () => t,
    set(next) {
      if (next === t) return;
      t = next;
      listeners.forEach((listener) => listener());
    },
    moving: () => moving,
    setMoving(on) {
      moving = on;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const isFresh = (head: Head, at: number) => head.moving() && head.read() - at < FRESH;

export function useFreshAt(head: Head, at: number | null): boolean {
  const seen = useRef<{ readonly at: number | null; readonly fresh: boolean }>({ at: null, fresh: false });
  if (seen.current.at !== at) seen.current = { at, fresh: at !== null && isFresh(head, at) };
  return seen.current.fresh;
}

export function useHead<T>(head: Head, select: (t: number) => T): T {
  return useSyncExternalStore(
    head.subscribe,
    () => select(head.read()),
    () => select(0),
  );
}

export function useTick(head: Head, draw: (t: number) => void, active = true): void {
  const latest = useRef(draw);

  useLayoutEffect(() => {
    latest.current = draw;
    draw(head.read());
  });

  useLayoutEffect(() => {
    if (!active) return;
    return head.subscribe(() => latest.current(head.read()));
  }, [head, active]);
}
