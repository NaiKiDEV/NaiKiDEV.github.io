import type { Product } from "./products.ts";
import type { Thunk } from "./thunk.ts";

export interface ProductApi {
  products(category: string, signal?: AbortSignal): Promise<Product[]>;
}

export interface Extra {
  readonly api: ProductApi;
}

export const loadProducts =
  (category: string): Thunk<State, Extra, Promise<void>> =>
  async (dispatch, getState, { api }) => {
    dispatch({ type: "products/loading" });
    let items: Product[];
    try {
      items = await api.products(category);
    } catch (error) {
      dispatch({ type: "products/failed", message: String(error) });
      return;
    }
    if (getState().filter.category !== category) return;
    dispatch({ type: "products/loaded", items });
  };

export interface State {
  readonly filter: { readonly category: string };
  readonly products: {
    readonly loading: boolean;
    readonly items: readonly Product[];
    readonly error: string | null;
  };
}

export type AppAction =
  | { readonly type: "filter/set"; readonly category: string }
  | { readonly type: "products/loading" }
  | { readonly type: "products/loaded"; readonly items: Product[] }
  | { readonly type: "products/failed"; readonly message: string };

export const initialState: State = {
  filter: { category: "shoes" },
  products: { loading: false, items: [], error: null },
};

export function reducer(state: State, action: AppAction): State {
  switch (action.type) {
    case "filter/set":
      return { ...state, filter: { category: action.category } };
    case "products/loading":
      return { ...state, products: { ...state.products, loading: true, error: null } };
    case "products/loaded":
      return { ...state, products: { loading: false, items: action.items, error: null } };
    case "products/failed":
      return { ...state, products: { ...state.products, loading: false, error: action.message } };
    default:
      return state;
  }
}
