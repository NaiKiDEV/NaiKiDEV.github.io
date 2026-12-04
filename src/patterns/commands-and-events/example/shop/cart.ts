import { command, createStore, event } from "../kernel/store";

export interface CartState {
  readonly items: Readonly<Record<string, number>>;
}

export const addItem = command<string>("addItem");
export const removeItem = command<string>("removeItem");

export const itemAdded = event<{ productId: string }>("itemAdded");
export const itemRemoved = event<{ productId: string }>("itemRemoved");

export function createCart() {
  return createStore<CartState>({ items: {} })
    .addCommandHandler(addItem, (ctx, productId) => {
      const { items } = ctx.state;
      const count = items[productId] ?? 0;
      ctx.setState({ items: { ...items, [productId]: count + 1 } });
      ctx.emit(itemAdded, { productId });
    })
    .addCommandHandler(removeItem, (ctx, productId) => {
      const { [productId]: count = 0, ...rest } = ctx.state.items;
      if (count === 0) return;
      const items = count > 1 ? { ...rest, [productId]: count - 1 } : rest;
      ctx.setState({ items });
      ctx.emit(itemRemoved, { productId });
    });
}
