import type { Product } from "../logic/cart";
import { useCart } from "./use-cart";

type Props = { product: Product };

export function AddButton({ product }: Props) {
  const { add, problem } = useCart();
  return (
    <button onClick={() => add(product)}>
      {problem === "out-of-stock"
        ? "No more in stock"
        : "Add to cart"}
    </button>
  );
}
