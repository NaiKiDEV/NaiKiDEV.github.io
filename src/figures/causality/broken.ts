import { findRoot, type Bus, type BusOptions, type Entry, type Handler, type Index, type Kind, type Message, type Tracer } from "./trace.ts";

export type Bug = "ambient" | "fallback" | "one-hop" | "unbounded" | "loop";

export interface RetryBus extends Bus {
  retry(message: Message, causedBy: string): Message;
}

const invoke = async (handler: Handler, message: Message) => handler(message);

const rethrow = (error: unknown) =>
  queueMicrotask(() => {
    throw error;
  });

export function createHeldBus({ record, newId = () => crypto.randomUUID(), onError = rethrow }: BusOptions): Bus {
  const handlers = new Map<string, Handler[]>();
  let current: string | null = null;

  const run = async (message: Message) => {
    const previous = current;
    current = message.id;
    try {
      for (const handler of handlers.get(message.name) ?? []) await handler(message);
    } catch (error) {
      onError(error);
    } finally {
      current = previous;
    }
  };

  return {
    on(name, handler) {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
    },
    dispatch(kind, name, causedBy = current) {
      const message: Message = { id: newId(), kind, name, causedBy };
      record(message);
      void run(message);
      return message;
    },
  };
}

export function createFallbackBus({ record, newId = () => crypto.randomUUID(), onError = rethrow }: BusOptions): Bus {
  const handlers = new Map<string, Handler[]>();
  const stack: string[] = [];
  const running: string[] = [];

  const run = (message: Message) => {
    stack.push(message.id);
    running.push(message.id);
    const pending: Promise<void>[] = [];
    try {
      for (const handler of handlers.get(message.name) ?? []) pending.push(invoke(handler, message).catch(onError));
    } finally {
      stack.pop();
    }
    void Promise.all(pending).then(() => {
      running.splice(running.indexOf(message.id), 1);
    });
  };

  return {
    on(name, handler) {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
    },
    dispatch(kind, name, causedBy) {
      const message: Message = { id: newId(), kind, name, causedBy: causedBy ?? stack.at(-1) ?? running.at(-1) ?? null };
      record(message);
      run(message);
      return message;
    },
  };
}

export function createRetryBus({ record, newId = () => crypto.randomUUID(), onError = rethrow }: BusOptions): RetryBus {
  const handlers = new Map<string, Handler[]>();
  const stack: string[] = [];

  const run = (message: Message) => {
    stack.push(message.id);
    try {
      for (const handler of handlers.get(message.name) ?? []) invoke(handler, message).catch(onError);
    } finally {
      stack.pop();
    }
  };

  const send = (id: string, kind: Kind, name: string, causedBy: string | null) => {
    const message: Message = { id, kind, name, causedBy };
    record(message);
    run(message);
    return message;
  };

  return {
    on(name, handler) {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
    },
    dispatch: (kind, name, causedBy = stack.at(-1) ?? null) => send(newId(), kind, name, causedBy),
    retry: (message, causedBy) => send(message.id, message.kind, message.name, causedBy),
  };
}

export interface LeakyTracer extends Tracer {
  index(): Index;
}

export function createLeakyTracer(capacity: number, now: () => number = Date.now): LeakyTracer {
  const ring: Entry[] = [];
  const byId = new Map<string, Entry>();
  const byCause = new Map<string, Entry[]>();
  let seq = 0;

  return {
    record(message) {
      const entry = { ...message, seq, at: now() };
      ring[seq % capacity] = entry;
      seq += 1;
      byId.set(entry.id, entry);
      if (entry.causedBy !== null) byCause.set(entry.causedBy, [...(byCause.get(entry.causedBy) ?? []), entry]);
      return entry;
    },
    entries() {
      const first = Math.max(0, seq - capacity);
      return Array.from({ length: seq - first }, (_, i) => ring[(first + i) % capacity]);
    },
    index: () => ({ byId, byCause }),
  };
}

export function collectOneHop(index: Index, id: string): Entry[] {
  const self = index.byId.get(id);
  return [...(self ? [self] : []), ...(index.byCause.get(id) ?? [])];
}

export interface Walk {
  readonly chain: Entry[];
  readonly steps: number;
  readonly stuck: boolean;
}

export function walkWithoutSeen(index: Index, id: string, limit: number): Walk {
  const root = findRoot(index, id);
  const top = index.byId.get(root);
  const found = new Set<Entry>(top ? [top] : []);
  const queue = [root];
  let i = 0;
  for (; i < queue.length && i < limit; i += 1) {
    for (const child of index.byCause.get(queue[i]) ?? []) {
      found.add(child);
      queue.push(child.id);
    }
  }
  return { chain: [...found].sort((a, b) => a.seq - b.seq), steps: i, stuck: i < queue.length };
}
