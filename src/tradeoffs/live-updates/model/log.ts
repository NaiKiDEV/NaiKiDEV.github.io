export type Kind = "request" | "stream";
export type Outcome = "data" | "empty" | "closed" | "cut" | "lost" | "refused";
export type Dir = "up" | "down";
export type Note = "ask" | "after" | "changes" | "empty" | "open" | "retry" | "change" | "ping" | "pong" | "refused" | "close";

export interface Wire {
  readonly kind: Kind;
  readonly start: number;
  readonly end: number | null;
  readonly outcome: Outcome | null;
  readonly conn: number | null;
}

export interface ConnSpan {
  readonly id: number;
  readonly opened: number;
  readonly died: number | null;
  readonly closed: number | null;
}

export interface Label {
  readonly note: Note;
  readonly wire?: WireHandle;
  readonly status?: number;
  readonly change?: number;
}

export interface Hop {
  readonly conn: number;
  readonly wire: number | null;
  readonly dir: Dir;
  readonly note: Note;
  readonly status: number | null;
  readonly change: number | null;
  readonly sent: number;
  readonly held: number | null;
  readonly got: number | null;
}

export interface Bytes {
  readonly at: number;
  readonly total: number;
}

export interface Trace {
  readonly wires: readonly Wire[];
  readonly conns: readonly ConnSpan[];
  readonly hops: readonly Hop[];
  readonly bytes: readonly Bytes[];
  readonly delivered: readonly (number | null)[];
}

export interface WireHandle {
  readonly index: number;
  end(outcome: Outcome): void;
  use(conn: number): void;
  readonly open: boolean;
}

export interface HopHandle {
  hold(): void;
  got(): void;
}

export interface Log {
  begin(kind: Kind): WireHandle;
  bytes(count: number): void;
  deliver(id: number): void;
  opened(conn: number): void;
  died(conn: number): void;
  closed(conn: number): void;
  hop(conn: number, dir: Dir, label: Label): HopHandle;
  finish(): Trace;
}

export const DROPS: readonly Outcome[] = ["cut", "lost", "refused"];

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

export function createLog(now: () => number, changes: number): Log {
  const wires: Mutable<Wire>[] = [];
  const conns = new Map<number, Mutable<ConnSpan>>();
  const hops: Mutable<Hop>[] = [];
  const bytes: Bytes[] = [];
  const delivered = Array.from({ length: changes + 1 }, (): number | null => null);
  let total = 0;

  return {
    begin(kind) {
      const wire: Mutable<Wire> = { kind, start: now(), end: null, outcome: null, conn: null };
      const index = wires.push(wire) - 1;
      let open = true;
      return {
        index,
        end(outcome) {
          if (!open) return;
          open = false;
          wire.end = now();
          wire.outcome = outcome;
        },
        use(conn) {
          wire.conn = conn;
        },
        get open() {
          return open;
        },
      };
    },
    bytes(count) {
      total += count;
      bytes.push({ at: now(), total });
    },
    deliver(id) {
      if (id < delivered.length && delivered[id] === null) delivered[id] = now();
    },
    opened(id) {
      conns.set(id, { id, opened: now(), died: null, closed: null });
    },
    died(id) {
      const conn = conns.get(id);
      if (conn && conn.died === null) conn.died = now();
    },
    closed(id) {
      const conn = conns.get(id);
      if (conn && conn.closed === null) conn.closed = now();
    },
    hop(conn, dir, { note, wire, status = null, change = null }) {
      const hop: Mutable<Hop> = { conn, wire: wire?.index ?? null, dir, note, status, change, sent: now(), held: null, got: null };
      hops.push(hop);
      return {
        hold() {
          hop.held = now();
        },
        got() {
          hop.got = now();
        },
      };
    },
    finish: () => ({ wires, conns: [...conns.values()], hops, bytes, delivered }),
  };
}
