import { on } from "../kernel/store";
import { itemAdded, removeItem } from "./cart";
import { productName } from "./catalog";
import { show } from "./notices";
import type { Shop } from "./shop";
import { reserve, soldOut } from "./stock";

export function wire({ cart, stock, notices }: Shop): void {
  on(cart, itemAdded, ({ productId }) => {
    stock.queue(reserve, productId);
  });
  on(stock, soldOut, ({ productId }) => {
    cart.queue(removeItem, productId);
    notices.queue(show, `${productName(productId)} just sold out.`);
  });
}
