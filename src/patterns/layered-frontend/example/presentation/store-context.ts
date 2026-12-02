import { createContext, useContext } from "react";
import { memoryStore, type CartStore } from "../logic/cart-store";
import { EMPTY_CART } from "../logic/cart";

export const StoreContext = createContext<CartStore>(memoryStore(EMPTY_CART));

export const useStore = (): CartStore => useContext(StoreContext);
