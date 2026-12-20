import { createAsyncThunk, type AsyncAction, type SerializedError, type ThunkApi } from "./async-thunk.ts";
import type { Extra, Product } from "./products.ts";

export interface State {
  readonly filter: { readonly category: string };
  readonly products: ProductsState;
}

export interface ProductsState {
  readonly status: "idle" | "loading" | "succeeded" | "failed";
  readonly category: string | null;
  readonly items: readonly Product[];
  readonly error: SerializedError | null;
  readonly requestId: string | null;
}

export const loadProducts = createAsyncThunk(
  "products/load",
  (category: string, { extra, signal }: ThunkApi<State, Extra>) => extra.api.products(category, signal),
  {
    condition: (category, { getState }) => {
      const { status, category: current } = getState().products;
      return !(status === "loading" && current === category);
    },
  },
);

export type AppAction =
  | { readonly type: "filter/set"; readonly category: string }
  | AsyncAction<"products/load", string, Product[]>;

export function products(state: ProductsState, action: AppAction): ProductsState {
  switch (action.type) {
    case loadProducts.pending:
      return { ...state, status: "loading", category: action.meta.arg, error: null, requestId: action.meta.requestId };
    case loadProducts.fulfilled:
      if (action.meta.requestId !== state.requestId) return state;
      return { ...state, status: "succeeded", items: action.payload, requestId: null };
    case loadProducts.rejected:
      if (action.meta.requestId !== state.requestId) return state;
      return { ...state, status: "failed", error: action.error, requestId: null };
    default:
      return state;
  }
}

export const initialProducts: ProductsState = {
  status: "idle",
  category: null,
  items: [],
  error: null,
  requestId: null,
};

export const initialState: State = { filter: { category: "shoes" }, products: initialProducts };

export type ProductsReducer = (state: ProductsState, action: AppAction) => ProductsState;

export function rootReducer(slice: ProductsReducer): (state: State, action: AppAction) => State {
  return (state, action) => {
    const filter = action.type === "filter/set" ? { category: action.category } : state.filter;
    const next = slice(state.products, action);
    return filter === state.filter && next === state.products ? state : { filter, products: next };
  };
}

export const reducer = rootReducer(products);
