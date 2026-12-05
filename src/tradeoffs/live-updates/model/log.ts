export type Kind = "request" | "stream";
export type Outcome = "data" | "empty" | "closed" | "cut" | "lost" | "refused";

export interface Wire {
  readonly kind: Kind;
  readonly start: number;
  readonly end: number | null;
  readonly outcome: Outcome | null;
}

export interface Bytes {
  readonly at: number;
  readonly total: number;
}

export interface Trace {
  readonly wires: readonly Wire[];
  readonly bytes: readonly Bytes[];
  readonly delivered: readonly (number | null)[];
}

export interface WireHandle {
  end(outcome: Outcome): void;
  readonly open: boolean;
}

export interface Log {
  begin(kind: Kind): WireHandle;
  bytes(count: number): void;
  deliver(id: number): void;
  finish(): Trace;
}

export const DROPS: readonly Outcome[] = ["cut", "lost", "refused"];

export function createLog(now: () => number, changes: number): Log {
  let wires: readonly Wire[] = [];
  let bytes: readonly Bytes[] = [];
  let total = 0;
  let delivered: readonly (number | null)[] = Array.from({ length: changes + 1 }, () => null);

  return {
    begin(kind) {
      const index = wires.length;
      wires = [...wires, { kind, start: now(), end: null, outcome: null }];
      let open = true;
      return {
        end(outcome) {
          if (!open) return;
          open = false;
          wires = wires.map((wire, i) => (i === index ? { ...wire, end: now(), outcome } : wire));
        },
        get open() {
          return open;
        },
      };
    },
    bytes(count) {
      total += count;
      bytes = [...bytes, { at: now(), total }];
    },
    deliver(id) {
      if (id < delivered.length && delivered[id] === null) {
        delivered = delivered.map((at, i) => (i === id ? now() : at));
      }
    },
    finish: () => ({ wires, bytes, delivered }),
  };
}
