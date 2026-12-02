export interface Product {
  id: string;
  name: string;
  price: number;
  stock: number;
}

export interface Line {
  productId: string;
  price: number;
  quantity: number;
}

export interface Cart {
  lines: readonly Line[];
}

export const EMPTY_CART: Cart = { lines: [] };

export type Problem = "out-of-stock";

export type Added =
  | { ok: true; cart: Cart }
  | { ok: false; problem: Problem };
