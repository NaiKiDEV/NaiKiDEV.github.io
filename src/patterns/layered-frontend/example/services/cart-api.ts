import type { CartStore } from "../logic/cart-store";
import { http } from "./http";

interface Item {
  sku: string;
  unit_price_cents: number;
  qty: number;
}

export const cartApi: CartStore = {
  async load() {
    const { items } = await http<{ items: Item[] }>(
      "GET",
      "/api/cart",
    );
    return {
      lines: items.map((i) => ({
        productId: i.sku,
        price: i.unit_price_cents,
        quantity: i.qty,
      })),
    };
  },
  async save(cart) {
    const items: Item[] = cart.lines.map((l) => ({
      sku: l.productId,
      unit_price_cents: l.price,
      qty: l.quantity,
    }));
    await http("PUT", "/api/cart", { items });
  },
};
