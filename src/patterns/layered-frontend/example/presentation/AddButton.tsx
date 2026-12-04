import type { Product } from "../logic/cart";
import { useCart } from "./use-cart";

type Props = { product: Product };

export function AddButton({ product }: Props) {
  const { add, refused } = useCart();
  const full = refused?.productId === product.id;
  return (
    <button type="button" onClick={() => add(product)}>
      {full ? "No more in stock" : "Add to cart"}
    </button>
  );
}
