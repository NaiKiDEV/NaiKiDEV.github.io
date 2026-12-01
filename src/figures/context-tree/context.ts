export interface Clock {
  now(): number;
  after(ms: number, callback: () => void): () => void;
}

declare const brand: unique symbol;

export type Key<T> = symbol & { readonly [brand]: T };

export interface Context {
  readonly signal: AbortSignal;
  readonly deadline: number | undefined;
  readonly clock: Clock;
  value<T>(key: Key<T>): T | undefined;
}

export type Cancel = (reason?: unknown) => void;

export const Canceled = new Error("context canceled");
export const DeadlineExceeded = new Error("context deadline exceeded");

export const MAX_DELAY = 2 ** 31 - 1;

export const systemClock: Clock = {
  now: () => performance.now(),
  after(ms, callback) {
    const timer = setTimeout(callback, ms);
    return () => clearTimeout(timer);
  },
};

export function root(clock: Clock = systemClock): Context {
  return { signal: new AbortController().signal, deadline: undefined, clock, value: () => undefined };
}

const backgroundContext = root();

export function background(): Context {
  return backgroundContext;
}

export function at(clock: Clock, time: number, callback: () => void): () => void {
  let stop = () => {};
  const arm = () => {
    const ms = time - clock.now();
    stop = ms > MAX_DELAY ? clock.after(MAX_DELAY, arm) : clock.after(ms, callback);
  };
  arm();
  return () => stop();
}

const noop: Cancel = () => {};

function derive(parent: Context, own?: number): [Context, Cancel] {
  const controller = new AbortController();
  const { clock } = parent;
  const child: Context = { ...parent, signal: controller.signal, deadline: own ?? parent.deadline };

  if (parent.signal.aborted) {
    controller.abort(parent.signal.reason);
    return [child, noop];
  }
  if (own !== undefined && own <= clock.now()) {
    controller.abort(DeadlineExceeded);
    return [child, noop];
  }

  let stopTimer = () => {};
  const onAbort = () => finish(parent.signal.reason);
  const finish = (reason: unknown) => {
    if (controller.signal.aborted) return;
    parent.signal.removeEventListener("abort", onAbort);
    stopTimer();
    controller.abort(reason);
  };

  parent.signal.addEventListener("abort", onAbort, { once: true });
  if (own !== undefined) {
    stopTimer = at(clock, own, () => finish(DeadlineExceeded));
  }

  return [child, (reason = Canceled) => finish(reason)];
}

export function withCancel(parent: Context): [Context, Cancel] {
  return derive(parent);
}

export function withDeadline(parent: Context, deadline: number): [Context, Cancel] {
  if (parent.deadline !== undefined && parent.deadline <= deadline) return derive(parent);
  return derive(parent, deadline);
}

export function withTimeout(parent: Context, ms: number): [Context, Cancel] {
  return withDeadline(parent, parent.clock.now() + ms);
}

export function createKey<T>(name: string): Key<T> {
  return Symbol(name) as Key<T>;
}

export function withValue<T>(parent: Context, key: Key<T>, value: T): Context {
  const lookup = <U>(wanted: Key<U>): U | undefined =>
    (wanted as symbol) === key ? (value as unknown as U) : parent.value(wanted);
  return { ...parent, value: lookup };
}
