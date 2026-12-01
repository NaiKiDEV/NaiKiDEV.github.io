import type { Store } from "./store.ts";

export const ROWS = ["count", "pair", "whole", "name"] as const;
export const ACTIONS = ["init", "+1", "step", "same", "name"] as const;

export type Row = (typeof ROWS)[number];
export type Action = (typeof ACTIONS)[number];

export interface Cell {
  readonly renders: number;
  readonly wakes: number;
  readonly capped: boolean;
}

export interface Column {
  readonly id: number;
  readonly action: Action;
  readonly cells: Readonly<Record<Row, Cell>>;
}

export interface Snapshot {
  readonly columns: readonly Column[];
  readonly totals: Readonly<Record<Row, number>>;
  readonly stores: readonly string[];
}

export interface Log {
  begin(action: Action): void;
  render(row: Row): void;
  wake(row: Row): void;
  cap(row: Row): void;
  subscribe(listener: () => void): () => void;
  read(): Snapshot;
}

const KEEP = 8;
const EMPTY_CELL: Cell = { renders: 0, wakes: 0, capped: false };

const emptyCells = (): Record<Row, Cell> => ({ count: EMPTY_CELL, pair: EMPTY_CELL, whole: EMPTY_CELL, name: EMPTY_CELL });
const zeroTotals = (): Record<Row, number> => ({ count: 0, pair: 0, whole: 0, name: 0 });

export const EMPTY_SNAPSHOT: Snapshot = {
  columns: [{ id: 0, action: "init", cells: emptyCells() }],
  totals: zeroTotals(),
  stores: [],
};

export function createLog(describe: () => readonly string[]): Log {
  let columns: readonly Column[] = EMPTY_SNAPSHOT.columns;
  let totals: Readonly<Record<Row, number>> = zeroTotals();
  let snapshot: Snapshot = { ...EMPTY_SNAPSHOT, stores: describe() };
  let scheduled = false;
  const listeners = new Set<() => void>();

  const flush = () => {
    scheduled = false;
    snapshot = { columns, totals, stores: describe() };
    listeners.forEach((listener) => listener());
  };

  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(flush);
  };

  const touch = (row: Row, next: (cell: Cell) => Cell) => {
    const last = columns[columns.length - 1];
    const cells = { ...last.cells, [row]: next(last.cells[row]) };
    columns = [...columns.slice(0, -1), { ...last, cells }];
    schedule();
  };

  return {
    begin(action) {
      const last = columns[columns.length - 1];
      columns = [...columns, { id: last.id + 1, action, cells: emptyCells() }].slice(-KEEP);
      schedule();
    },
    render(row) {
      totals = { ...totals, [row]: totals[row] + 1 };
      touch(row, (cell) => ({ ...cell, renders: cell.renders + 1 }));
    },
    wake(row) {
      touch(row, (cell) => ({ ...cell, wakes: cell.wakes + 1 }));
    },
    cap(row) {
      touch(row, (cell) => (cell.capped ? cell : { ...cell, capped: true }));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read: () => snapshot,
  };
}

export function watched<S>(store: Store<S>, onWake: () => void): Store<S> {
  return {
    getState: () => store.getState(),
    setState: (update) => store.setState(update),
    subscribe: (listener) =>
      store.subscribe(() => {
        onWake();
        listener();
      }),
  };
}
