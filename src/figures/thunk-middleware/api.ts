import type { Product, ProductApi } from "./products.ts";

export interface Category {
  readonly name: string;
  readonly latency: number;
  readonly count: number;
  readonly fails: boolean;
}

export const CATEGORIES: readonly Category[] = [
  { name: "shoes", latency: 800, count: 6, fails: false },
  { name: "bags", latency: 1600, count: 4, fails: false },
  { name: "hats", latency: 500, count: 7, fails: false },
  { name: "boots", latency: 2600, count: 3, fails: false },
  { name: "belts", latency: 600, count: 5, fails: true },
];

export const FALLBACK: Category = CATEGORIES[0];

export function category(name: string): Category {
  return CATEGORIES.find((entry) => entry.name === name) ?? FALLBACK;
}

export function serverError(): Error {
  return Object.assign(new Error("Service Unavailable"), { name: "HttpError", code: "503" });
}

export function fakeApi(sleep: (ms: number) => Promise<void>): ProductApi {
  return {
    async products(name) {
      const entry = category(name);
      await sleep(entry.latency);
      if (entry.fails) throw serverError();
      return Array.from({ length: entry.count }, (_, index): Product => ({
        id: index + 1,
        name: `${entry.name} ${index + 1}`,
        category: entry.name,
      }));
    },
  };
}
