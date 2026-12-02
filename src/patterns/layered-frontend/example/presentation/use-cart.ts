import { useState } from "react";
import { addToCart } from "../logic/add-to-cart";
import { EMPTY_CART, type Problem, type Product } from "../logic/cart";
import { useStore } from "./store-context";

export function useCart() {
  const store = useStore();
  const [cart, setCart] = useState(EMPTY_CART);
  const [problem, setProblem] = useState<Problem | null>(null);

  async function add(product: Product) {
    const added = await addToCart(store, product);
    if (added.ok) setCart(added.cart);
    setProblem(added.ok ? null : added.problem);
  }

  return { cart, problem, add };
}
