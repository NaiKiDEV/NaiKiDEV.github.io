export type Kind = "command" | "event";

export interface Message {
  readonly id: string;
  readonly kind: Kind;
  readonly name: string;
  readonly causedBy: string | null;
}

export type Handler = (message: Message) => void | Promise<void>;

export interface Bus {
  on(name: string, handler: Handler): void;
  dispatch(kind: Kind, name: string, causedBy?: string | null): Message;
}

export interface BusOptions {
  readonly record: (message: Message) => void;
  readonly newId?: () => string;
  readonly onError?: (error: unknown) => void;
}

const invoke = async (handler: Handler, message: Message) => handler(message);

const rethrow = (error: unknown) =>
  queueMicrotask(() => {
    throw error;
  });

export function createBus({ record, newId = () => crypto.randomUUID(), onError = rethrow }: BusOptions): Bus {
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

  return {
    on(name, handler) {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
    },
    dispatch(kind, name, causedBy = stack.at(-1) ?? null) {
      const message: Message = { id: newId(), kind, name, causedBy };
      record(message);
      run(message);
      return message;
    },
  };
}

export interface Entry extends Message {
  readonly seq: number;
  readonly at: number;
}

export interface Tracer {
  record(message: Message): Entry;
  entries(): Entry[];
}

export function createTracer(capacity: number, now: () => number = Date.now): Tracer {
  const ring: Entry[] = [];
  let seq = 0;

  return {
    record(message) {
      const entry = { ...message, seq, at: now() };
      ring[seq % capacity] = entry;
      seq += 1;
      return entry;
    },
    entries() {
      const first = Math.max(0, seq - capacity);
      return Array.from({ length: seq - first }, (_, i) => ring[(first + i) % capacity]);
    },
  };
}

export interface Index {
  readonly byId: ReadonlyMap<string, Entry>;
  readonly byCause: ReadonlyMap<string, readonly Entry[]>;
}

export function buildIndex(entries: readonly Entry[]): Index {
  const byId = new Map<string, Entry>();
  const byCause = new Map<string, Entry[]>();
  for (const entry of entries) {
    if (!byId.has(entry.id)) byId.set(entry.id, entry);
    if (entry.causedBy === null) continue;
    const siblings = byCause.get(entry.causedBy);
    if (siblings) siblings.push(entry);
    else byCause.set(entry.causedBy, [entry]);
  }
  return { byId, byCause };
}

export function findRoot(index: Index, id: string): string {
  const seen = new Set([id]);
  let current = id;
  for (;;) {
    const parent = index.byId.get(current)?.causedBy ?? null;
    if (parent === null || !index.byId.has(parent) || seen.has(parent)) return current;
    seen.add(parent);
    current = parent;
  }
}

export function collectChain(index: Index, id: string): Entry[] {
  const root = findRoot(index, id);
  const seen = new Set([root]);
  const queue = [root];
  for (let i = 0; i < queue.length; i += 1) {
    for (const child of index.byCause.get(queue[i]) ?? []) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      queue.push(child.id);
    }
  }
  return queue.flatMap((each) => index.byId.get(each) ?? []).sort((a, b) => a.seq - b.seq);
}

export function isCut(index: Index, entry: Entry): boolean {
  return entry.causedBy !== null && !index.byId.has(entry.causedBy);
}
