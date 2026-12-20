import {
  createAsyncThunk,
  serializeError,
  type Rejected,
  type Settled,
  type ThunkApi,
} from "./async-thunk.ts";
import {
  loadProducts,
  products,
  reducer,
  rootReducer,
  type AppAction,
  type ProductsState,
  type State,
} from "./catalog.ts";
import type { Extra, Product } from "./products.ts";
import type { Thunk } from "./thunk.ts";

export const BUGS = ["no-request-id", "no-condition", "no-race", "swallowed"] as const;

export type Bug = (typeof BUGS)[number];

type Prefix = "products/load";

export type Load = (category: string, signal?: AbortSignal) => Thunk<State, Extra, Promise<unknown>>;

export interface Setup {
  readonly load: Load;
  readonly reducer: (state: State, action: AppAction) => State;
}

const fetchProducts = (category: string, { extra, signal }: ThunkApi<State, Extra>) => extra.api.products(category, signal);

const loadingSame = (category: string, getState: () => State) => {
  const { status, category: current } = getState().products;
  return status === "loading" && current === category;
};

function productsWithoutGuard(state: ProductsState, action: AppAction): ProductsState {
  switch (action.type) {
    case loadProducts.fulfilled:
      return { ...state, status: "succeeded", items: action.payload, requestId: null };
    case loadProducts.rejected:
      return { ...state, status: "failed", error: action.error, requestId: null };
    default:
      return products(state, action);
  }
}

function whenAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

function brokenLoad(bug: "no-race" | "swallowed"): Load {
  const types = {
    pending: "products/load/pending",
    fulfilled: "products/load/fulfilled",
    rejected: "products/load/rejected",
  } as const;

  return (category, signal) => (dispatch, getState, extra) => {
    const requestId = crypto.randomUUID();
    const controller = new AbortController();
    const abort = (reason?: unknown) => controller.abort(reason);
    const forward = () => abort(signal?.reason);

    const rejected = (error: unknown, condition = false): Rejected<Prefix, string> => ({
      type: types.rejected,
      error: serializeError(error),
      meta: { arg: category, requestId, aborted: controller.signal.aborted, condition },
    });

    const settle = async (): Promise<Settled<Prefix, string, Product[]>> => {
      if (loadingSame(category, getState)) {
        return rejected({ name: "ConditionError", message: "Skipped by condition" }, true);
      }
      if (signal?.aborted) forward();
      signal?.addEventListener("abort", forward, { once: true });
      dispatch({ type: types.pending, meta: { arg: category, requestId } });
      let result: Settled<Prefix, string, Product[]>;
      try {
        const work = fetchProducts(category, { getState, extra, signal: controller.signal, requestId });
        const payload = bug === "no-race" ? await work : await Promise.race([work, whenAborted(controller.signal)]);
        result = { type: types.fulfilled, payload, meta: { arg: category, requestId } };
      } catch (error) {
        result = rejected(error);
      } finally {
        signal?.removeEventListener("abort", forward);
      }
      dispatch(result);
      return result;
    };

    const promise = settle();
    if (bug === "swallowed") return promise.then(() => undefined);
    return Object.assign(promise, {
      requestId,
      abort,
      unwrap: () =>
        promise.then((action) => {
          if ("error" in action) throw action.error;
          return action.payload;
        }),
    });
  };
}

export function setup(bug: Bug | null): Setup {
  switch (bug) {
    case "no-request-id":
      return { load: loadProducts, reducer: rootReducer(productsWithoutGuard) };
    case "no-condition":
      return { load: createAsyncThunk("products/load", fetchProducts), reducer };
    case "no-race":
    case "swallowed":
      return { load: brokenLoad(bug), reducer };
    default:
      return { load: loadProducts, reducer };
  }
}
