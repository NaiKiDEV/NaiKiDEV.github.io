import { emitTrace } from "../../../lessons/bus";
import type { Cart } from "../../../patterns/layered-frontend/logic/cart";
import type { CartStore } from "../../../patterns/layered-frontend/logic/cart-store";

interface Loaded {
  readonly sku: string | null;
}

let clicked: string | null = null;
let busy = 0;
let undecided: readonly Loaded[] = [];

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function failed(label: string, error: unknown): void {
  const detail = error instanceof Error ? error.message : String(error);
  emitTrace({ layer: "services", piece: "api", label, detail, tone: "error" });
}

export function noteAddClick(sku: string): void {
  clicked = sku;
  setTimeout(() => {
    if (clicked === sku) clicked = null;
  }, 0);
}

export function flushDecisions(): void {
  const open = undecided;
  undecided = [];
  for (const flow of open) {
    const label = flow.sku ? `addProduct(${flow.sku}): out of stock` : "addProduct: out of stock";
    emitTrace({ layer: "logic", piece: "rules", label, tone: "error" });
  }
}

export function isStoreIdle(): boolean {
  return busy === 0 && undecided.length === 0;
}

export function tracedStore(inner: CartStore): CartStore {
  return {
    async load(): Promise<Cart> {
      const sku = clicked;
      clicked = null;
      if (sku) emitTrace({ layer: "presentation", piece: "hook", label: `useCart().add(${sku})` });
      emitTrace({ layer: "logic", piece: "usecase", label: "addToCart: store.load()" });
      emitTrace({ layer: "services", piece: "api", label: "cartApi.load()" });
      busy += 1;
      try {
        const cart = await inner.load();
        undecided = [...undecided, { sku }];
        busy += 1;
        setTimeout(() => {
          busy -= 1;
          flushDecisions();
        }, 0);
        return cart;
      } catch (error) {
        failed("cartApi.load() threw", error);
        throw error;
      } finally {
        busy -= 1;
      }
    },
    async save(cart: Cart): Promise<void> {
      const flow = undecided[0];
      undecided = undecided.slice(1);
      if (flow) {
        const label = flow.sku ? `addProduct(${flow.sku}): ok` : "addProduct: ok";
        emitTrace({ layer: "logic", piece: "rules", label });
      }
      emitTrace({ layer: "logic", piece: "usecase", label: `store.save(${plural(cart.lines.length, "line")})` });
      emitTrace({ layer: "services", piece: "api", label: "cartApi.save()" });
      busy += 1;
      try {
        await inner.save(cart);
      } catch (error) {
        failed("cartApi.save() threw", error);
        throw error;
      } finally {
        busy -= 1;
      }
    },
  };
}
