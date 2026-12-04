import { createContext, useContext } from "react";
import type { CartState } from "../logic/cart-state";

export const CartContext = createContext<CartState | null>(null);

export function useCartState(): CartState {
  const state = useContext(CartContext);
  if (!state) throw new Error("useCart needs a CartContext above it.");
  return state;
}
