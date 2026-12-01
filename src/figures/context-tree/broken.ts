import { Canceled, DeadlineExceeded, at, withCancel, withTimeout, type Cancel, type Context } from "./context.ts";

export type Bug = "late-listener" | "timer-overflow" | "past-deadline" | "wall-clock";

export interface Contexts {
  withCancel(parent: Context): [Context, Cancel];
  withTimeout(parent: Context, ms: number): [Context, Cancel];
}

export const correct: Contexts = { withCancel, withTimeout };

const noop: Cancel = () => {};

export function createBroken(bug: Bug, wall: () => number): Contexts {
  const now = (context: Context) => (bug === "wall-clock" ? wall() : context.clock.now());

  const derive = (parent: Context, own?: number): [Context, Cancel] => {
    const controller = new AbortController();
    const { clock } = parent;
    const child: Context = { ...parent, signal: controller.signal, deadline: own ?? parent.deadline };
    const past = own !== undefined && own <= now(parent);

    if (bug === "past-deadline" && past) {
      controller.abort(DeadlineExceeded);
      return [child, noop];
    }
    if (bug !== "late-listener" && parent.signal.aborted) {
      controller.abort(parent.signal.reason);
      return [child, noop];
    }
    if (past) {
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
      const expire = () => finish(DeadlineExceeded);
      stopTimer =
        bug === "timer-overflow" || bug === "wall-clock"
          ? clock.after(own - now(parent), expire)
          : at(clock, own, expire);
    }

    return [child, (reason = Canceled) => finish(reason)];
  };

  return {
    withCancel: (parent) => derive(parent),
    withTimeout(parent, ms) {
      const deadline = now(parent) + ms;
      if (parent.deadline !== undefined && parent.deadline <= deadline) return derive(parent);
      return derive(parent, deadline);
    },
  };
}
