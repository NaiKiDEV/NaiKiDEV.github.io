export interface Clock {
  now(): number;
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(id: number | undefined): void;
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

export interface VirtualClock extends Clock {
  pending(): number;
  run(limit: number): Promise<void>;
}

interface Timer {
  readonly id: number;
  readonly at: number;
  readonly callback: () => void;
}

const SETTLE_TICKS = 64;

async function settle(): Promise<void> {
  for (let i = 0; i < SETTLE_TICKS; i += 1) await Promise.resolve();
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("Aborted", "AbortError");
}

export function createClock(): VirtualClock {
  let now = 0;
  let nextId = 1;
  let timers: readonly Timer[] = [];

  const clock: VirtualClock = {
    now: () => now,
    setTimeout(callback, ms) {
      const timer = { id: nextId, at: now + Math.max(0, ms), callback };
      nextId += 1;
      const index = timers.findIndex((other) => other.at > timer.at);
      timers = index === -1 ? [...timers, timer] : [...timers.slice(0, index), timer, ...timers.slice(index)];
      return timer.id;
    },
    clearTimeout(id) {
      timers = timers.filter((timer) => timer.id !== id);
    },
    sleep(ms, signal) {
      return new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          reject(abortReason(signal));
          return;
        }
        const onAbort = () => {
          clock.clearTimeout(id);
          reject(abortReason(signal as AbortSignal));
        };
        const id = clock.setTimeout(() => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        }, ms);
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    },
    pending: () => timers.length,
    async run(limit) {
      await settle();
      while (timers.length > 0 && timers[0].at <= limit) {
        const [timer, ...rest] = timers;
        timers = rest;
        now = timer.at;
        timer.callback();
        await settle();
      }
    },
  };

  return clock;
}
