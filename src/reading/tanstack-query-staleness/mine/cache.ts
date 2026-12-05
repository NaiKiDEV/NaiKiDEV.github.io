export interface Entry<T> {
  readonly value: T;
  readonly updatedAt: number;
  readonly invalidated: boolean;
}

export const isStale = (entry: Entry<unknown> | undefined, staleTime: number, now: number): boolean =>
  entry === undefined || entry.invalidated || now - entry.updatedAt >= staleTime;

export function createCache<T>(gcTime: number, clock: () => number = Date.now) {
  const entries = new Map<string, Entry<T>>();
  const watchers = new Map<string, number>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const stopTimer = (key: string) => {
    clearTimeout(timers.get(key));
    timers.delete(key);
  };

  const scheduleRemoval = (key: string) => {
    stopTimer(key);
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        if (!watchers.get(key)) entries.delete(key);
      }, gcTime),
    );
  };

  return {
    read: (key: string): Entry<T> | undefined => entries.get(key),
    write: (key: string, value: T): void => {
      entries.set(key, { value, updatedAt: clock(), invalidated: false });
    },
    invalidate: (key: string): void => {
      const entry = entries.get(key);
      if (entry) entries.set(key, { ...entry, invalidated: true });
    },
    watch: (key: string): (() => void) => {
      stopTimer(key);
      watchers.set(key, (watchers.get(key) ?? 0) + 1);
      return () => {
        const left = (watchers.get(key) ?? 1) - 1;
        watchers.set(key, left);
        if (left === 0) scheduleRemoval(key);
      };
    },
  };
}
