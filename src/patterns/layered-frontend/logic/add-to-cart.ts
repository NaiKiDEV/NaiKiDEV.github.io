import type { Added, Product } from "./cart";
import type { CartStore } from "./cart-store";
import { addProduct } from "./rules";

export async function addToCart(
  store: CartStore,
  product: Product,
): Promise<Added> {
  const cart = await store.load();
  const added = addProduct(cart, product);
  if (added.ok) await store.save(added.cart);
  return added;
}
