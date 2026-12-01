import { DeadlineExceeded, Canceled, root, type Cancel, type Clock, type Context } from "./context.ts";
import { correct, createBroken, type Contexts } from "./broken.ts";
import { ROOT, type Action, type Flag, type NodeSpec, type Program } from "./program.ts";
import type { Driver, Env, Scenario } from "../kit/tape/simulate.ts";
import type { Outcome, SpanHandle } from "../kit/tape/recorder.ts";

export const INPUT_LANE = "input";

export type Cause = "done" | "canceled" | "deadline" | "other";

export interface Ended {
  readonly cause: Cause;
  readonly at: number;
}

export const keys = {
  born: (id: string) => `born:${id}`,
  deadline: (id: string) => `deadline:${id}`,
  timer: (id: string) => `timer:${id}`,
  edge: (id: string) => `edge:${id}`,
  ended: (id: string) => `ended:${id}`,
  dropped: (id: string) => `dropped:${id}`,
  skew: "skew",
};

type Listener = EventListenerOrEventListenerObject | null;

interface Live {
  readonly context: Context;
  readonly cancel: Cancel;
  readonly span: SpanHandle;
  readonly listeners: Map<Listener, string>;
}

const OUTCOMES: Record<Cause, Outcome> = { done: "ok", canceled: "aborted", deadline: "failed", other: "aborted" };

export function timerDelay(ms: number): number {
  return Math.max(0, ms | 0);
}

function causeOf(reason: unknown): Cause {
  if (reason === Canceled) return "canceled";
  if (reason === DeadlineExceeded) return "deadline";
  return "other";
}

function track(signal: AbortSignal, onAdd: (listener: Listener) => void, onRemove: (listener: Listener) => void): void {
  Object.defineProperties(signal, {
    addEventListener: {
      value(type: string, listener: Listener, options?: boolean | AddEventListenerOptions) {
        if (type === "abort") onAdd(listener);
        EventTarget.prototype.addEventListener.call(signal, type, listener, options);
      },
    },
    removeEventListener: {
      value(type: string, listener: Listener, options?: boolean | EventListenerOptions) {
        if (type === "abort") onRemove(listener);
        EventTarget.prototype.removeEventListener.call(signal, type, listener, options);
      },
    },
  });
}

export function contextTree(program: Program, flag: Flag | null): Scenario<Action> {
  return (env: Env): Driver<Action> => {
    const { clock: virtual, rec } = env;
    const nodes = new Map<string, Live>();
    const rootListeners = new Map<Listener, string>();
    let creating: string | null = null;
    let finishing: string | null = null;
    let skew = 0;
    const timed = new Set<string>();

    const clock: Clock = {
      now: virtual.now,
      after(ms, callback) {
        const owner = creating;
        if (owner) timed.add(owner);
        const mark = (on: boolean) => owner && rec.set(keys.timer(owner), on);
        const id = virtual.setTimeout(() => {
          mark(false);
          callback();
        }, timerDelay(ms));
        mark(true);
        return () => {
          virtual.clearTimeout(id);
          mark(false);
        };
      },
    };

    const contexts: Contexts = flag && flag !== "leak" ? createBroken(flag, () => virtual.now() + skew) : correct;
    const listenersOf = (id: string) => (id === ROOT ? rootListeners : nodes.get(id)?.listeners);

    const watch = (signal: AbortSignal, listeners: Map<Listener, string>) =>
      track(
        signal,
        (listener) => {
          if (!creating) return;
          listeners.set(listener, creating);
          rec.set(keys.edge(creating), true);
        },
        (listener) => {
          const owner = listeners.get(listener);
          if (owner === undefined) return;
          listeners.delete(listener);
          rec.set(keys.edge(owner), false);
        },
      );

    const ended = (id: string, reason: unknown) => {
      const node = nodes.get(id);
      if (!node) return;
      const cause = finishing === id ? "done" : causeOf(reason);
      for (const owner of node.listeners.values()) rec.set(keys.edge(owner), false);
      node.listeners.clear();
      rec.set(keys.ended(id), { cause, at: virtual.now() } satisfies Ended);
      node.span.end(OUTCOMES[cause]);
    };

    const background = root(clock);
    watch(background.signal, rootListeners);

    const spawn = (spec: NodeSpec) => {
      const parent = spec.parent === ROOT ? background : nodes.get(spec.parent)?.context;
      if (!parent || !listenersOf(spec.parent)) return;
      const span = rec.span(spec.id, spec.id, { running: true });
      const reading = flag === "wall-clock" ? virtual.now() + skew : virtual.now();
      creating = spec.id;
      const [context, cancel] =
        spec.timeout === undefined ? contexts.withCancel(parent) : contexts.withTimeout(parent, spec.timeout);
      creating = null;
      const listeners = new Map<Listener, string>();
      nodes.set(spec.id, { context, cancel, span, listeners });
      watch(context.signal, listeners);
      rec.set(keys.born(spec.id), reading);
      rec.set(keys.deadline(spec.id), context.deadline);
      if (spec.timeout !== undefined && parent.deadline !== undefined && context.deadline === parent.deadline) span.tag("shorter");
      if (timed.has(spec.id)) span.tag("timer");
      if (parent.signal.aborted) span.tag("born");
      if (context.signal.aborted) ended(spec.id, context.signal.reason);
      else EventTarget.prototype.addEventListener.call(context.signal, "abort", () => ended(spec.id, context.signal.reason), { once: true });
    };

    const cancel = (id: string) => {
      rec.mark(INPUT_LANE, `cancel ${id}`, "cancel");
      nodes.get(id)?.cancel();
    };

    const finish = (id: string) => {
      if (flag === "leak") {
        rec.set(keys.dropped(id), true);
        return;
      }
      finishing = id;
      nodes.get(id)?.cancel();
      finishing = null;
    };

    for (const spec of program.nodes) {
      virtual.setTimeout(() => spawn(spec), spec.at);
      if (spec.done !== undefined) virtual.setTimeout(() => finish(spec.id), spec.done);
    }
    for (const [at, id] of program.cancels ?? []) virtual.setTimeout(() => cancel(id), at);
    const { jump } = program;
    if (jump) {
      virtual.setTimeout(() => {
        skew += jump.ms;
        rec.mark(INPUT_LANE, "clock", "jump");
        if (flag === "wall-clock") rec.set(keys.skew, skew);
      }, jump.at);
    }

    return {
      input(action) {
        if (action.kind === "cancel") cancel(action.node);
      },
    };
  };
}
