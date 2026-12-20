import { applyMiddleware, type Middleware } from "./middleware.ts";
import { createStore, type Action, type Listener } from "./store.ts";

export type Thunk<S, E, R> = (dispatch: Dispatch<S, E>, getState: () => S, extra: E) => R;

export interface Dispatch<S, E> {
  <R>(thunk: Thunk<S, E, R>): R;
  <T extends Action>(action: T): T;
}

export function thunkMiddleware<S, E>(extra: E): Middleware<S> {
  return ({ dispatch, getState }) =>
    (next) =>
    (value) => {
      if (typeof value === "function") return value(dispatch, getState, extra);
      return next(value);
    };
}

export interface ThunkStore<S, E> {
  getState(): S;
  dispatch: Dispatch<S, E>;
  subscribe(listener: Listener): () => void;
}

export function createThunkStore<S, A extends Action, E>(
  reducer: (state: S, action: A) => S,
  initial: S,
  extra: E,
  ...middlewares: Middleware<S>[]
): ThunkStore<S, E> {
  const store = createStore(reducer, initial);
  const chain = applyMiddleware(store, thunkMiddleware<S, E>(extra), ...middlewares);

  function dispatch<R>(thunk: Thunk<S, E, R>): R;
  function dispatch<T extends Action>(action: T): T;
  function dispatch(value: unknown): unknown {
    return chain(value);
  }

  return { getState: store.getState, subscribe: store.subscribe, dispatch };
}
