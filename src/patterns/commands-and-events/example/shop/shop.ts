import { seal, type Sealed } from "../kernel/store";
import type { Timeline } from "../kernel/timeline";
import type { StockApi } from "../services/stock-api";
import { createCart, type CartState } from "./cart";
import { createNotices, type NoticesState } from "./notices";
import { createStock, loadStock, type StockState } from "./stock";
import { wire } from "./wiring";

export type Shop = {
  cart: Sealed<CartState>;
  stock: Sealed<StockState>;
  notices: Sealed<NoticesState>;
};

export function createShop(api: StockApi, timeline?: Timeline): Shop {
  const shop: Shop = {
    cart: seal(createCart()),
    stock: seal(createStock(api)),
    notices: seal(createNotices()),
  };
  timeline?.connect(shop);
  wire(shop);
  return shop;
}

export async function loadShop(shop: Shop): Promise<void> {
  const { status } = await shop.stock.queue(loadStock);
  if (status !== "handled") throw new Error("Stock didn't load.");
}
