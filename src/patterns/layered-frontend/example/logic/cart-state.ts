import { addToCart } from "./add-to-cart";
import {
  EMPTY_CART,
  type Cart,
  type Problem,
  type Product,
} from "./cart";
import type { CartStore } from "./cart-store";

export interface CartView {
  cart: Cart;
  refused: { productId: string; problem: Problem } | null;
  failed: boolean;
}

export type CartState = ReturnType<typeof createCartState>;

const START: CartView = { cart: EMPTY_CART, refused: null, failed: false };

export function createCartState(store: CartStore) {
  let view = START;
  let queue: Promise<void> = Promise.resolve();
  const listeners = new Set<() => void>();

  function set(next: CartView) {
    view = next;
    listeners.forEach((listener) => listener());
  }

  async function addNow(product: Product) {
    try {
      const added = await addToCart(store, product);
      set(
        added.ok
          ? { cart: added.cart, refused: null, failed: false }
          : {
              ...view,
              refused: { productId: product.id, problem: added.problem },
            },
      );
    } catch {
      set({ ...view, failed: true });
    }
  }

  return {
    get: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async load() {
      set({ ...START, cart: await store.load() });
    },
    add(product: Product): Promise<void> {
      queue = queue.then(() => addNow(product));
      return queue;
    },
  };
}
