import { createRefs, shotOf, show, usedText, type Shot } from "./shot.ts";
import type { Store } from "./store.ts";

export const ROWS = ["count", "pair", "whole", "name"] as const;
export const STORES = ["counter", "profile"] as const;

export type Row = (typeof ROWS)[number];
export type StoreName = (typeof STORES)[number];
export type Action = "init" | "+1" | "step" | "same" | "name";
export type Verdict = "idle" | "read" | "render" | "wasted" | "foreign" | "stale";

export interface Check {
  readonly before: Shot | null;
  readonly now: Shot;
  readonly same: boolean;
}

export interface Cell {
  readonly renders: number;
  readonly wakes: number;
  readonly order: number;
  readonly capped: boolean;
  readonly check: Check | null;
}

export interface Held {
  readonly ref: number;
  readonly fields: readonly (readonly [key: string, value: string])[];
}

export interface Patch {
  readonly store: StoreName;
  readonly field: string;
  readonly before: string;
  readonly after: string;
  readonly same: boolean;
}

export interface Column {
  readonly id: number;
  readonly action: Action;
  readonly cells: Readonly<Record<Row, Cell>>;
  readonly patch: Patch | null;
  readonly held: Readonly<Record<StoreName, Held>> | null;
}

export interface Snapshot {
  readonly columns: readonly Column[];
  readonly totals: Readonly<Record<Row, number>>;
  readonly prior: Readonly<Record<Row, Check | null>>;
}

export interface Log {
  begin(action: Action): void;
  settle(patch: Patch | null): void;
  render(row: Row): void;
  wake(row: Row): void;
  read(row: Row, value: unknown, uses?: string): void;
  hold(row: Row, value: unknown, uses?: string): void;
  cap(row: Row): void;
  subscribe(listener: () => void): () => void;
  snapshot(): Snapshot;
}

type States = Readonly<Record<StoreName, () => object>>;

const KEEP = 8;
const EMPTY_CELL: Cell = { renders: 0, wakes: 0, order: 0, capped: false, check: null };

export const OWNER: Readonly<Record<Row, StoreName>> = { count: "counter", pair: "counter", whole: "counter", name: "profile" };

const eachRow = <T>(value: T): Record<Row, T> => ({ count: value, pair: value, whole: value, name: value });

export const EMPTY_SNAPSHOT: Snapshot = {
  columns: [{ id: 0, action: "init", cells: eachRow(EMPTY_CELL), patch: null, held: null }],
  totals: eachRow(0),
  prior: eachRow<Check | null>(null),
};

export function verdictOf(column: Column, row: Row): Verdict {
  const { renders, wakes, check } = column.cells[row];
  const unchanged = check?.before ? usedText(check.before) === usedText(check.now) : false;
  if (renders > 0) return unchanged ? "wasted" : "render";
  if (wakes === 0) return "idle";
  if (column.patch && column.patch.store !== OWNER[row]) return "foreign";
  return check?.before && !unchanged ? "stale" : "read";
}

export function createLog(states: States): Log {
  const refs = createRefs();
  const held = new Map<Row, { value: unknown; shot: Shot }>();
  const listeners = new Set<() => void>();
  let columns: readonly Column[] = EMPTY_SNAPSHOT.columns;
  let totals: Readonly<Record<Row, number>> = EMPTY_SNAPSHOT.totals;
  let prior: Readonly<Record<Row, Check | null>> = EMPTY_SNAPSHOT.prior;
  let scheduled = false;

  const look = (name: StoreName): Held => {
    const state = states[name]();
    return { ref: refs(state), fields: Object.entries(state).map(([key, value]) => [key, show(value)]) };
  };
  const lookAll = () => ({ counter: look("counter"), profile: look("profile") });

  const patchLast = (next: (column: Column) => Column) => {
    const last = columns[columns.length - 1];
    if (last) columns = [...columns.slice(0, -1), next(last)];
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(flush);
  };

  const touch = (row: Row, next: (cell: Cell, column: Column) => Cell) =>
    patchLast((column) => ({ ...column, cells: { ...column.cells, [row]: next(column.cells[row], column) } }));

  patchLast((column) => ({ ...column, held: lookAll() }));
  let snapshot: Snapshot = { columns, totals, prior };

  function flush() {
    scheduled = false;
    snapshot = { columns, totals, prior };
    listeners.forEach((listener) => listener());
  }

  return {
    begin(action) {
      const last = columns[columns.length - 1];
      if (!last) return;
      const next = { ...prior };
      for (const row of ROWS) next[row] = last.cells[row].check ?? prior[row];
      prior = next;
      columns = [...columns, { id: last.id + 1, action, cells: eachRow(EMPTY_CELL), patch: null, held: last.held }].slice(-KEEP);
    },
    settle(patch) {
      const now = lookAll();
      patchLast((column) => ({ ...column, patch, held: now }));
    },
    render(row) {
      totals = { ...totals, [row]: totals[row] + 1 };
      touch(row, (cell) => ({ ...cell, renders: cell.renders + 1 }));
    },
    wake(row) {
      touch(row, (cell, column) => ({
        ...cell,
        wakes: cell.wakes + 1,
        order: cell.order || 1 + ROWS.filter((each) => column.cells[each].wakes > 0).length,
      }));
    },
    read(row, value, uses) {
      const cell = columns[columns.length - 1]?.cells[row];
      const last = held.get(row);
      if (!cell || !last || cell.wakes === 0) return;
      const same = Object.is(last.value, value);
      if (same && cell.check) return;
      const check: Check = { before: last.shot, now: shotOf(refs, value, uses), same };
      touch(row, (each) => ({ ...each, check }));
    },
    hold(row, value, uses) {
      const last = held.get(row);
      if (last && Object.is(last.value, value)) return;
      const shot = shotOf(refs, value, uses);
      held.set(row, { value, shot });
      if (!last) touch(row, (cell) => ({ ...cell, check: { before: null, now: shot, same: false } }));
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
    snapshot: () => snapshot,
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
