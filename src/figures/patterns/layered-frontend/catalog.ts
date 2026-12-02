import type { Product } from "../../../patterns/layered-frontend/logic/cart";

export interface ServerLine {
  readonly sku: string;
  readonly qty: number;
}

export const PRODUCTS: readonly Product[] = [
  { id: "mug", name: "Mug", price: 1200, stock: 2 },
  { id: "notebook", name: "Notebook", price: 850, stock: 6 },
  { id: "pen", name: "Pen", price: 250, stock: 12 },
];

export const SEED: readonly ServerLine[] = [{ sku: "notebook", qty: 1 }];

export function productOf(sku: string): Product | undefined {
  return PRODUCTS.find((p) => p.id === sku);
}

export function lowStock(): Product {
  return PRODUCTS.reduce((low, p) => (p.stock < low.stock ? p : low));
}

export function money(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function describeLines(lines: readonly ServerLine[]): string {
  if (lines.length === 0) return "empty";
  return lines.map((l) => `${l.sku} ×${l.qty}`).join(", ");
}
