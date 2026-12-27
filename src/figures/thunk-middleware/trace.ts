import { initialState, loadProducts, reducer, type AppAction, type State } from "./by-hand.ts";
import { applyMiddleware, logger, type Middleware, type Next } from "./middleware.ts";
import type { Extra } from "./products.ts";
import { createStore } from "./store.ts";
import { thunkMiddleware } from "./thunk.ts";

export const DISPATCH_FIGURE = "thunk-dispatch";
export const SLOTS = 7;

export const ORDERS = {
  "thunk-first": ["thunk", "logger"],
  "logger-first": ["logger", "thunk"],
} as const;

export type Order = keyof typeof ORDERS;
export type Stage = "thunk" | "logger" | "reducer";
export type CellKind = "called" | "next" | "logged" | "reduced" | "same";

export interface Cell {
  readonly kind: CellKind;
  readonly text: string;
}

export interface Row {
  readonly id: number;
  readonly parent: number | null;
  readonly nested: boolean;
  readonly label: string;
  readonly note: string;
  readonly depth: number;
  readonly fn: boolean;
  readonly cells: Partial<Record<Stage, Cell>>;
  readonly change: Change | null;
}

export interface Change {
  readonly before: State;
  readonly after: State;
}

export interface Rig {
  readonly stages: readonly Stage[];
  subscribe(listener: () => void): () => void;
  rows(): readonly Row[];
  getState(): State;
  dispatchAction(category: string): void;
  dispatchThunk(category: string): void;
}

type ThunkFn = (dispatch: Next, getState: () => State, extra: Extra) => unknown;

const keyOf = (value: unknown): object | null =>
  (typeof value === "object" && value !== null) || typeof value === "function" ? (value as object) : null;

function describe(before: State, after: State, action: AppAction): Cell {
  if (after === before) return { kind: "same", text: "no change" };
  switch (action.type) {
    case "filter/set":
      return { kind: "reduced", text: `filter ${action.category}` };
    case "products/loading":
      return { kind: "reduced", text: "loading" };
    case "products/loaded":
      return { kind: "reduced", text: `${action.items.length} items` };
    case "products/failed":
      return { kind: "reduced", text: "error" };
    default:
      return { kind: "reduced", text: "changed" };
  }
}

function noteOf(value: unknown): string {
  if (typeof value !== "object" || value === null) return "";
  const action = value as AppAction;
  switch (action.type) {
    case "filter/set":
      return action.category;
    case "products/loaded":
      return `${action.items.length}`;
    default:
      return "";
  }
}

export function createRig(order: Order, extra: Extra): Rig {
  let rows: readonly Row[] = [];
  let nextId = 1;
  const listeners = new Set<() => void>();
  const ids = new WeakMap<object, number>();
  const parents = new WeakMap<object, number>();
  const labels = new WeakMap<object, string>();
  const depths = new Map<number, number>();
  let calling: number | null = null;

  const emit = () => listeners.forEach((listener) => listener());

  const setCell = (value: unknown, stage: Stage, cell: Cell, change: Change | null = null) => {
    const key = keyOf(value);
    const id = key ? ids.get(key) : undefined;
    if (id === undefined) return;
    rows = rows.map((row) => (row.id === id ? { ...row, cells: { ...row.cells, [stage]: cell }, change: change ?? row.change } : row));
    emit();
  };

  const enter = (value: unknown) => {
    const key = keyOf(value);
    if (!key || ids.has(key)) return;
    const id = nextId;
    nextId += 1;
    ids.set(key, id);
    const parent = parents.get(key);
    const depth = parent === undefined ? 0 : (depths.get(parent) ?? 0) + 1;
    depths.set(id, depth);
    const fn = typeof value === "function";
    const label = fn ? (labels.get(key) ?? "function") : String((value as { type?: unknown }).type);
    const nested = parent !== undefined && parent === calling;
    rows = [...rows, { id, parent: parent ?? null, nested, label, note: noteOf(value), depth, fn, cells: {}, change: null }].slice(-SLOTS);
    emit();
  };

  const traced = (fn: ThunkFn): ThunkFn => {
    const id = ids.get(fn);
    return (dispatch, getState, extraArg) => {
      setCell(fn, "thunk", { kind: "called", text: "called" });
      const child: Next = (value) => {
        const key = keyOf(value);
        if (key && id !== undefined) parents.set(key, id);
        return dispatch(value);
      };
      const outer = calling;
      calling = id ?? null;
      try {
        return fn(child, getState, extraArg);
      } finally {
        calling = outer;
      }
    };
  };

  const probe =
    (stage: "thunk" | "logger", middleware: Middleware<State>, outer: boolean): Middleware<State> =>
    (api) => {
      const wrap = middleware(api);
      return (next) => {
        const inner = wrap((value) => {
          if (stage === "thunk") setCell(value, "thunk", { kind: "next", text: "next" });
          return next(value);
        });
        return (value) => {
          if (outer) enter(value);
          if (stage === "thunk" && typeof value === "function") return inner(traced(value as ThunkFn));
          return inner(value);
        };
      };
    };

  const tracedReducer = (state: State, action: AppAction): State => {
    const next = reducer(state, action);
    setCell(action, "reducer", describe(state, next, action), { before: state, after: next });
    return next;
  };

  const stages = ORDERS[order];
  const middlewareFor = (stage: "thunk" | "logger"): Middleware<State> =>
    stage === "thunk"
      ? thunkMiddleware<State, Extra>(extra)
      : logger((value) => setCell(value, "logger", { kind: "logged", text: "logged" }));

  const store = createStore(tracedReducer, initialState);
  const dispatch = applyMiddleware(store, ...stages.map((stage, index) => probe(stage, middlewareFor(stage), index === 0)));

  return {
    stages: [...stages, "reducer"],
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    rows: () => rows,
    getState: store.getState,
    dispatchAction(category) {
      dispatch({ type: "filter/set", category });
    },
    dispatchThunk(category) {
      const thunk = loadProducts(category);
      labels.set(thunk, `loadProducts("${category}")`);
      void dispatch(thunk);
    },
  };
}
