export interface Action {
  readonly type: string;
}

export type Listener = () => void;

export interface Store<S, A extends Action> {
  getState(): S;
  dispatch(action: A): A;
  subscribe(listener: Listener): () => void;
}

export function createStore<S, A extends Action>(reducer: (state: S, action: A) => S, initial: S): Store<S, A> {
  let state = initial;
  const listeners = new Set<Listener>();

  return {
    getState: () => state,
    dispatch(action) {
      state = reducer(state, action);
      listeners.forEach((listener) => listener());
      return action;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
