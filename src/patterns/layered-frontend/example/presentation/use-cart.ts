import { useSyncExternalStore } from "react";
import { useCartState } from "./cart-context";

export function useCart() {
  const state = useCartState();
  const view = useSyncExternalStore(state.subscribe, state.get);
  return { ...view, add: state.add };
}
