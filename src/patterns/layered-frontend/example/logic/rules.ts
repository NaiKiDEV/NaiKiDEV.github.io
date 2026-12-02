import type { Added, Cart, Line, Product } from "./cart";

export function addProduct(
  cart: Cart,
  product: Product,
): Added {
  const line = cart.lines.find(
    (l) => l.productId === product.id,
  );
  const quantity = (line?.quantity ?? 0) + 1;
  if (quantity > product.stock) {
    const problem = "out-of-stock";
    return { ok: false, problem };
  }
  const next: Line = {
    productId: product.id,
    price: product.price,
    quantity,
  };
  const others = cart.lines.filter(
    (l) => l !== line,
  );
  const lines = [...others, next];
  return { ok: true, cart: { lines } };
}

export function total(cart: Cart): number {
  return cart.lines.reduce(
    (sum, l) => sum + l.price * l.quantity,
    0,
  );
}
