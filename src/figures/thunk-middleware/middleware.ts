import type { Action, Store } from "./store.ts";

export type Next = (value: unknown) => unknown;

export interface MiddlewareApi<S> {
  getState(): S;
  dispatch: Next;
}

export type Middleware<S> = (api: MiddlewareApi<S>) => (next: Next) => Next;

export function applyMiddleware<S, A extends Action>(store: Store<S, A>, ...middlewares: Middleware<S>[]): Next {
  let dispatch: Next = () => {
    throw new Error("Can't dispatch while the middleware is being set up");
  };
  const api: MiddlewareApi<S> = {
    getState: store.getState,
    dispatch: (value) => dispatch(value),
  };
  const last: Next = (value) => store.dispatch(value as A);
  dispatch = middlewares.map((middleware) => middleware(api)).reduceRight((next, wrap) => wrap(next), last);
  return dispatch;
}

export const logger =
  (log: (value: unknown, state: unknown) => void): Middleware<unknown> =>
  ({ getState }) =>
  (next) =>
  (value) => {
    const result = next(value);
    log(value, getState());
    return result;
  };
