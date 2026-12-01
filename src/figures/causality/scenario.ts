import { buildIndex, createBus, createTracer, type Bus, type Entry, type Handler, type Kind, type Message } from "./trace.ts";
import { createFallbackBus, createHeldBus, createLeakyTracer, createRetryBus, type Bug } from "./broken.ts";
import type { Driver, Env, Scenario, Stamped, Tape } from "../kit/tape/simulate.ts";
import type { SpanHandle } from "../kit/tape/recorder.ts";

export const FIGURE = "causality";
export const BUGS = ["ambient", "fallback", "one-hop", "unbounded", "loop"] as const satisfies readonly Bug[];
export const ACTIONS = ["place order", "add to cart", "sign in"] as const;
export const CAPACITY = 40;
export const TRACE = "trace";
export const HISTORY = "history";

export type Action = (typeof ACTIONS)[number];
export type Via = "root" | "ambient" | "explicit";

export interface Node {
  readonly entry: Entry;
  readonly span: number;
  readonly truth: string | null;
  readonly via: Via;
}

export interface Snapshot {
  readonly kept: readonly Node[];
  readonly size: number;
}

interface Pending {
  readonly truth: string | null;
  readonly via: Via;
}

const FAIL_RATE = 0.35;
const RETRY_DELAY = 600;
const ROOT: Pending = { truth: null, via: "root" };

export function causality(bug: Bug | null): Scenario<Action> {
  return (env: Env): Driver<Action> => {
    const { clock, rec } = env;
    const leaky = bug === "unbounded" ? createLeakyTracer(CAPACITY, clock.now) : null;
    const tracer = leaky ?? createTracer(CAPACITY, clock.now);
    const spans = new Map<Message, SpanHandle>();
    const nodes = new Map<number, Node>();
    const messages = new Map<string, Message>();
    const attempts = new Map<string, number>();
    let history: readonly Node[] = [];
    let pending = ROOT;
    let next = 0;

    const record = (message: Message) => {
      const entry = tracer.record(message);
      const span = rec.span(message.kind, message.name, { running: true });
      if (message.kind === "event") span.end("ok");
      spans.set(message, span);
      if (!messages.has(message.id)) messages.set(message.id, message);
      const node: Node = { entry, span: span.id, ...pending };
      pending = ROOT;
      nodes.set(entry.seq, node);
      history = [...history, node];
      const entries = tracer.entries();
      const size = leaky ? leaky.index().byId.size : buildIndex(entries).byId.size;
      rec.set(TRACE, { kept: entries.map((each) => nodes.get(each.seq) as Node), size } satisfies Snapshot);
      rec.set(HISTORY, history);
    };

    const options = {
      record,
      newId: () => {
        next += 1;
        return `m${next}`;
      },
    };

    const retryBus = bug === "loop" ? createRetryBus(options) : null;
    const bus: Bus =
      retryBus ?? (bug === "ambient" ? createHeldBus(options) : bug === "fallback" ? createFallbackBus(options) : createBus(options));

    const on = (name: string, handler: Handler) =>
      bus.on(name, async (message) => {
        try {
          await handler(message);
        } finally {
          spans.get(message)?.end("ok");
        }
      });

    const emit = (cause: Message, kind: Kind, name: string) => {
      pending = { truth: cause.id, via: "ambient" };
      return bus.dispatch(kind, name);
    };

    const follow = (cause: Message, kind: Kind, name: string) => {
      pending = { truth: cause.id, via: "explicit" };
      return bus.dispatch(kind, name, bug === "ambient" ? undefined : cause.id);
    };

    const wait = (key: string, message: Message, min: number, range: number) =>
      clock.sleep(min + Math.round(env.random(`${key}:${message.id}`) * range));

    on("place order", async (order) => {
      emit(order, "event", "order placed");
      await wait("pay", order, 250, 400);
      follow(order, "command", "charge card");
    });

    on("charge card", async (charge) => {
      const attempt = (attempts.get(charge.id) ?? 0) + 1;
      attempts.set(charge.id, attempt);
      await wait(`charge${attempt}`, charge, 500, 700);
      const failed = attempt === 1 && env.random(`fail:${charge.id}`) < FAIL_RATE;
      follow(charge, "event", failed ? "charge failed" : "card charged");
    });

    on("charge failed", async (failure) => {
      await clock.sleep(RETRY_DELAY);
      const original = failure.causedBy === null ? undefined : messages.get(failure.causedBy);
      if (retryBus && original) {
        pending = { truth: failure.id, via: "explicit" };
        retryBus.retry(original, failure.id);
      } else {
        follow(failure, "command", "retry charge");
      }
    });

    on("retry charge", async (charge) => {
      await wait("retry", charge, 400, 500);
      follow(charge, "event", "card charged");
    });

    on("card charged", (charged) => {
      emit(charged, "command", "send receipt");
    });

    on("send receipt", async (receipt) => {
      await wait("mail", receipt, 300, 400);
      follow(receipt, "event", "receipt sent");
    });

    on("add to cart", (add) => {
      emit(add, "event", "cart changed");
    });

    on("cart changed", async (change) => {
      emit(change, "command", "update total");
      await wait("save", change, 400, 400);
      follow(change, "command", "save cart");
    });

    on("update total", (update) => {
      emit(update, "event", "total changed");
    });

    on("save cart", async (save) => {
      await wait("store", save, 300, 600);
      follow(save, "event", "cart saved");
    });

    on("sign in", async (signIn) => {
      await wait("auth", signIn, 400, 600);
      follow(signIn, "event", "signed in");
    });

    on("signed in", (session) => {
      emit(session, "command", "load cart");
    });

    on("load cart", async (load) => {
      await wait("fetch", load, 300, 500);
      follow(load, "event", "cart loaded");
    });

    return {
      input(action) {
        pending = ROOT;
        bus.dispatch("command", action, null);
      },
    };
  };
}

export const SEED = 1;

const SCRIPT: readonly [number, Action][] = [
  [300, "place order"],
  [800, "add to cart"],
  [1250, "place order"],
  [2300, "sign in"],
  [2700, "add to cart"],
  [3500, "place order"],
  [4400, "add to cart"],
  [5000, "sign in"],
];

export const SCRIPTED: Tape<Action> = {
  seed: SEED,
  inputs: SCRIPT.map(([at, value]): Stamped<Action> => ({ at, value })),
};
