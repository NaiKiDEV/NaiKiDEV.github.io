import type { Cart } from "./cart";

export interface CartStore {
  load(): Promise<Cart>;
  save(cart: Cart): Promise<void>;
}

export function memoryStore(cart: Cart): CartStore {
  return {
    load: async () => cart,
    save: async (next) => {
      cart = next;
    },
  };
}
