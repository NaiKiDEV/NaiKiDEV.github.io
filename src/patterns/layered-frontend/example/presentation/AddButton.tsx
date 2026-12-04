import type { Product } from "../logic/cart";
import { useCart } from "./use-cart";

type Props = { product: Product };

export function AddButton({ product }: Props) {
  const { add, refused } = useCart();
  const full = refused?.productId === product.id;
  return (
    <button type="button" onClick={() => add(product)}>
      {full ? "Sold out" : "Add to cart"}
    </button>
  );
}
