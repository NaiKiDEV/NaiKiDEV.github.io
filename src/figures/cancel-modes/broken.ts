import type { Clock, Config, Effects, Handler, Mode, Options, Run, Subscription } from "./effects.ts";

export type Bug = "unguarded" | "debounce" | "by-name" | "parallel-default" | "jam" | "queue-leak";

interface RunState {
  readonly runs: Set<AbortController>;
  queue: Promise<void>;
  pending: number | undefined;
}

interface Effect<S> {
  readonly event: string;
  readonly mode: Mode;
  readonly debounce: number;
  readonly handle: (payload: unknown, run: Run<S>) => Promise<void>;
  readonly write: (patch: Partial<S>) => void;
  readonly clock: Clock;
  readonly onError: (error: unknown) => void;
  readonly state: RunState;
}

const ignore = () => {};

export function createBrokenEffects<E, S>(bug: Bug, config: Config<S> & { clock: Clock }): Effects<E, S> {
  const effects = new Set<Effect<S>>();
  const byName = new Map<string, RunState>();

  const freshState = (): RunState => ({ runs: new Set(), queue: Promise.resolve(), pending: undefined });

  const stateFor = (event: string): RunState => {
    if (bug !== "by-name") return freshState();
    const state = byName.get(event) ?? freshState();
    byName.set(event, state);
    return state;
  };

  const abortAll = (effect: Effect<S>) => {
    for (const controller of effect.state.runs) controller.abort();
    effect.state.runs.clear();
  };

  const run = async (effect: Effect<S>, payload: unknown, controller: AbortController) => {
    const { signal } = controller;
    const write = (patch: Partial<S>) => {
      if (bug === "unguarded" || !signal.aborted) effect.write(patch);
    };
    try {
      if (!signal.aborted) await effect.handle(payload, { signal, write });
    } catch (error) {
      if (bug === "jam") throw error;
      if (!signal.aborted) effect.onError(error);
    } finally {
      effect.state.runs.delete(controller);
    }
  };

  const start = (effect: Effect<S>, payload: unknown) => {
    const { state } = effect;
    if (effect.mode === "switch") abortAll(effect);
    if (effect.mode === "drop" && state.runs.size > 0) return;

    if (effect.mode === "queue" && bug === "queue-leak") {
      state.queue = state.queue.then(() => {
        const controller = new AbortController();
        state.runs.add(controller);
        return run(effect, payload, controller);
      });
      return;
    }

    const controller = new AbortController();
    state.runs.add(controller);

    if (effect.mode === "queue") {
      state.queue = state.queue.then(() => run(effect, payload, controller));
      state.queue.catch(ignore);
    } else {
      run(effect, payload, controller).catch(ignore);
    }
  };

  const schedule = (effect: Effect<S>, payload: unknown) => {
    const { state } = effect;
    if (effect.debounce <= 0) {
      start(effect, payload);
      return;
    }
    effect.clock.clearTimeout(state.pending);
    if (effect.mode === "switch") abortAll(effect);
    state.pending = effect.clock.setTimeout(() => {
      state.pending = undefined;
      start(effect, payload);
    }, effect.debounce);
  };

  const cancel = (effect: Effect<S>) => {
    if (bug !== "debounce") {
      effect.clock.clearTimeout(effect.state.pending);
      effect.state.pending = undefined;
    }
    abortAll(effect);
  };

  return {
    on<K extends keyof E & string>(event: K, handler: Handler<E[K], S>, options: Options = {}): Subscription {
      const effect: Effect<S> = {
        event,
        mode: options.mode ?? (bug === "parallel-default" ? "parallel" : "switch"),
        debounce: options.debounce ?? 0,
        handle: (payload, run) => handler(payload as E[K], run),
        write: config.write,
        clock: config.clock,
        onError: config.onError ?? ignore,
        state: stateFor(event),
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
