export interface Product {
  id: string;
  name: string;
  price: number;
}

export const PRODUCTS: readonly Product[] = [
  { id: "mug", name: "Mug", price: 1200 },
  { id: "notebook", name: "Notebook", price: 850 },
  { id: "pen", name: "Pen", price: 250 },
];

export function productName(id: string): string {
  return PRODUCTS.find((p) => p.id === id)?.name ?? id;
}
