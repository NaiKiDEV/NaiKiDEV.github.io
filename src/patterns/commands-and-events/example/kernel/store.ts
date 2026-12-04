import {
  commandQueued,
  commandSettled,
  commandStarted,
  eventFailed,
  is,
  stateChanged,
  type Args,
  type Command,
  type CommandContext,
  type CommandDef,
  type CommandHandler,
  type EventContext,
  type EventDef,
  type EventHandler,
  type Listener,
  type Queue,
  type Result,
  type Sealed,
  type Store,
  type StoreEvent,
} from "./types";

export * from "./types";

type Cause = number | null;

let nextId = 1;
const delivering: number[] = [];

interface Waiting {
  readonly def: CommandDef<unknown>;
  readonly command: Command;
  readonly done: (result: Result) => void;
}

export function createStore<S>(initial: S): Store<S> {
  const handlers = new Map<object, CommandHandler<S, unknown>>();
  const reactions = new Map<object, EventHandler<S, unknown>[]>();
  const listeners = new Set<Listener>();
  const waiting: Waiting[] = [];
  let state = initial;
  let running = false;

  function publish<D>(def: EventDef<D>, data: D, causedBy: Cause) {
    const e: StoreEvent = { id: nextId++, def, data, causedBy };
    delivering.push(e.id);
    try {
      listeners.forEach((listener) => listener(e));
    } finally {
      delivering.pop();
    }
    return e;
  }

  function enqueue(def: CommandDef<unknown>, data: unknown, cause: Cause) {
    const command = { id: nextId++, name: def.name, data, causedBy: cause };
    const result = new Promise<Result>((done) => {
      waiting.push({ def, command, done });
    });
    publish(commandQueued, command, cause);
    void Promise.resolve().then(drain);
    return result;
  }

  const queue: Queue = (def, ...args) =>
    enqueue(def, args[0], delivering.at(-1) ?? null);

  async function run(job: Waiting, emitted: StoreEvent[]): Promise<Result> {
    const { def, command } = job;
    const handler = handlers.get(def);
    if (!handler) return { status: "invalid" };
    const ctx: CommandContext<S> = {
      get state() {
        return state;
      },
      setState(next) {
        const prev = state;
        state = next instanceof Function ? next(prev) : next;
        if (state === prev) return;
        publish(stateChanged, { prev, next: state }, command.id);
      },
      emit<D>(def: EventDef<D>, ...args: Args<D>) {
        emitted.push(publish(def, args[0] as D, command.id));
      },
    };
    try {
      await handler(ctx, command.data);
      return { status: "handled" };
    } catch (error) {
      return { status: "failed", error };
    }
  }

  function react(e: StoreEvent) {
    const ctx: EventContext<S> = {
      get state() {
        return state;
      },
      queue: (def, ...args) => enqueue(def, args[0], e.id),
    };
    for (const handler of reactions.get(e.def) ?? []) {
      try {
        handler(ctx, e.data);
      } catch (error) {
        publish(eventFailed, { event: e, error }, e.id);
      }
    }
  }

  async function drain() {
    if (running) return;
    running = true;
    for (let job = waiting.shift(); job; job = waiting.shift()) {
      const { command } = job;
      const emitted: StoreEvent[] = [];
      publish(commandStarted, command, command.id);
      const result = await run(job, emitted);
      publish(commandSettled, { ...result, command }, command.id);
      job.done(result);
      emitted.forEach(react);
    }
    running = false;
  }

  return {
    get state() {
      return state;
    },
    queue,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    addCommandHandler(def, handler) {
      handlers.set(def, handler as CommandHandler<S, unknown>);
      return this;
    },
    addEventHandler(def, handler) {
      const list = reactions.get(def) ?? [];
      reactions.set(def, [...list, handler as EventHandler<S, unknown>]);
      return this;
    },
  };
}

export function seal<S>(store: Store<S>): Sealed<S> {
  return Object.freeze({
    get state() {
      return store.state;
    },
    queue: store.queue,
    subscribe: store.subscribe,
  });
}

export function on<D>(
  store: Sealed<unknown>,
  def: EventDef<D>,
  react: (data: D) => void,
): () => void {
  return store.subscribe((e) => {
    if (is(e, def)) react(e.data);
  });
}
