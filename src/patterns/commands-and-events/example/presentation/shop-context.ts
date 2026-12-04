import { createContext, use } from "react";
import type { Shop } from "../shop/shop";

export const ShopContext = createContext<Shop | null>(null);

export function useShop(): Shop {
  const shop = use(ShopContext);
  if (!shop) throw new Error("useShop needs a ShopContext above it.");
  return shop;
}
