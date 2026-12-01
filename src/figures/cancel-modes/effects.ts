export type Mode = "switch" | "drop" | "queue" | "parallel";

export interface Run<S> {
  readonly signal: AbortSignal;
  write(patch: Partial<S>): void;
}

export type Handler<P, S> = (payload: P, run: Run<S>) => Promise<void>;

export interface Clock {
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(id: number | undefined): void;
}

export interface Options {
  readonly mode?: Mode;
  readonly debounce?: number;
}

export interface Config<S> {
  readonly write: (patch: Partial<S>) => void;
  readonly clock?: Clock;
  readonly onError?: (error: unknown) => void;
}

export interface Subscription {
  cancel(): void;
  off(): void;
}

export interface Effects<E, S> {
  on<K extends keyof E & string>(event: K, handler: Handler<E[K], S>, options?: Options): Subscription;
  emit<K extends keyof E & string>(event: K, payload: E[K]): void;
}

interface Effect<S> {
  readonly event: string;
  readonly mode: Mode;
  readonly debounce: number;
  readonly handle: (payload: unknown, run: Run<S>) => Promise<void>;
  readonly write: (patch: Partial<S>) => void;
  readonly clock: Clock;
  readonly onError: (error: unknown) => void;
  readonly runs: Set<AbortController>;
  queue: Promise<void>;
  pending: number | undefined;
}

const systemClock: Clock = {
  setTimeout: (callback, ms) => Number(globalThis.setTimeout(callback, ms)),
  clearTimeout: (id) => globalThis.clearTimeout(id),
};

function abortAll<S>(effect: Effect<S>): void {
  for (const controller of effect.runs) controller.abort();
  effect.runs.clear();
}

function start<S>(effect: Effect<S>, payload: unknown): void {
  if (effect.mode === "switch") abortAll(effect);
  if (effect.mode === "drop" && effect.runs.size > 0) return;

  const controller = new AbortController();
  effect.runs.add(controller);

  if (effect.mode === "queue") {
    effect.queue = effect.queue.then(() => run(effect, payload, controller));
  } else {
    void run(effect, payload, controller);
  }
}

async function run<S>(effect: Effect<S>, payload: unknown, controller: AbortController): Promise<void> {
  const { signal } = controller;
  const write = (patch: Partial<S>) => {
    if (!signal.aborted) effect.write(patch);
  };
  try {
    if (!signal.aborted) await effect.handle(payload, { signal, write });
  } catch (error) {
    if (!signal.aborted) queueMicrotask(() => effect.onError(error));
  } finally {
    effect.runs.delete(controller);
  }
}

function schedule<S>(effect: Effect<S>, payload: unknown): void {
  if (effect.debounce <= 0) {
    start(effect, payload);
    return;
  }
  effect.clock.clearTimeout(effect.pending);
  if (effect.mode === "switch") abortAll(effect);
  effect.pending = effect.clock.setTimeout(() => {
    effect.pending = undefined;
    start(effect, payload);
  }, effect.debounce);
}

function cancel<S>(effect: Effect<S>): void {
  effect.clock.clearTimeout(effect.pending);
  effect.pending = undefined;
  abortAll(effect);
}

const rethrow = (error: unknown) => {
  throw error;
};

export function createEffects<E, S>(config: Config<S>): Effects<E, S> {
  const effects = new Set<Effect<S>>();

  return {
    on<K extends keyof E & string>(event: K, handler: Handler<E[K], S>, options: Options = {}): Subscription {
      const effect: Effect<S> = {
        event,
        mode: options.mode ?? "switch",
        debounce: options.debounce ?? 0,
        handle: (payload, run) => handler(payload as E[K], run),
        write: config.write,
        clock: config.clock ?? systemClock,
        onError: config.onError ?? rethrow,
        runs: new Set(),
        queue: Promise.resolve(),
        pending: undefined,
      };
      effects.add(effect);
      return {
        cancel: () => cancel(effect),
        off: () => {
          cancel(effect);
          effects.delete(effect);
        },
      };
    },
    emit<K extends keyof E & string>(event: K, payload: E[K]): void {
      for (const effect of effects) if (effect.event === event) schedule(effect, payload);
    },
  };
}
