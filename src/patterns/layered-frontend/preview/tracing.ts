import { emitTrace } from "../../../pattern-kit/bus";
import type { Cart } from "../example/logic/cart";
import { createCartState, type CartState, type CartView } from "../example/logic/cart-state";
import type { CartStore } from "../example/logic/cart-store";

type Caller = { readonly kind: "add"; readonly sku: string } | { readonly kind: "load" };

export interface OpenCart {
  readonly cart: CartState;
  close(): void;
}

let caller: Caller | null = null;
let busy = 0;
let deciding: readonly string[] = [];

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function describe(cart: Cart): string {
  if (cart.lines.length === 0) return "empty";
  return cart.lines.map((l) => `${l.productId}: ${l.quantity}`).join(", ");
}

function failed(label: string, error: unknown): void {
  const detail = error instanceof Error ? error.message : String(error);
  emitTrace({ layer: "services", piece: "api", label, detail, tone: "error" });
}

async function track<T>(work: () => Promise<T>): Promise<T> {
  busy += 1;
  try {
    return await work();
  } finally {
    busy -= 1;
  }
}

function settle(sku: string): void {
  const at = deciding.indexOf(sku);
  if (at >= 0) deciding = deciding.filter((_, i) => i !== at);
}

function traceView(view: CartView): void {
  if (!view.refused) {
    emitTrace({ layer: "logic", piece: "state", label: `cartState: ${describe(view.cart)}`, tone: "return" });
    return;
  }
  const sku = view.refused.productId;
  settle(sku);
  emitTrace({ layer: "logic", piece: "rules", label: `addProduct(${sku}): out of stock`, tone: "error" });
  emitTrace({ layer: "logic", piece: "state", label: `cartState: refused ${sku}`, tone: "error" });
}

export function isStoreIdle(): boolean {
  return busy === 0;
}

export function tracedStore(inner: CartStore): CartStore {
  return {
    async load(): Promise<Cart> {
      const from = caller;
      caller = null;
      const label = from?.kind === "add" ? "addToCart: store.load()" : "cartState.load(): store.load()";
      emitTrace({ layer: "logic", piece: from?.kind === "add" ? "usecase" : "state", label });
      emitTrace({ layer: "services", piece: "api", label: "cartApi.load()" });
      try {
        const cart = await track(() => inner.load());
        if (from?.kind === "add") deciding = [...deciding, from.sku];
        return cart;
      } catch (error) {
        failed("cartApi.load() threw", error);
        throw error;
      }
    },
    async save(cart: Cart): Promise<void> {
      const [sku, ...rest] = deciding;
      deciding = rest;
      if (sku) emitTrace({ layer: "logic", piece: "rules", label: `addProduct(${sku}): ok` });
      emitTrace({ layer: "logic", piece: "usecase", label: `store.save(${plural(cart.lines.length, "line")})` });
      emitTrace({ layer: "services", piece: "api", label: "cartApi.save()" });
      try {
        await track(() => inner.save(cart));
      } catch (error) {
        failed("cartApi.save() threw", error);
        throw error;
      }
    },
  };
}

function via<T>(from: Caller, run: () => Promise<T>): Promise<T> {
  caller = from;
  try {
    return track(run);
  } finally {
    caller = null;
  }
}

export function openCart(store: CartStore): OpenCart {
  const inner = createCartState(store);
  const close = inner.subscribe(() => traceView(inner.get()));
  const cart: CartState = {
    ...inner,
    add(product) {
      emitTrace({ layer: "presentation", piece: "hook", label: `useCart().add(${product.id})` });
      return via({ kind: "add", sku: product.id }, () => inner.add(product));
    },
    load() {
      return via({ kind: "load" }, () => inner.load());
    },
  };
  return { cart, close };
}
