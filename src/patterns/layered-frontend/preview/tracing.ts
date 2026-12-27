import { emitTrace } from "../../../pattern-kit/bus";
import type { Cart } from "../example/logic/cart";
import { createCartState, type CartState, type CartView } from "../example/logic/cart-state";
import type { CartStore } from "../example/logic/cart-store";

interface Job {
  readonly sku: string | null;
  last: number | null;
}

export interface OpenCart {
  readonly cart: CartState;
  close(): void;
}

let busy = 0;
let click: number | null = null;
let shownBy: number | null = null;
let requester: number | null = null;
const answers = new Map<number, number>();

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function describe(cart: Cart): string {
  if (cart.lines.length === 0) return "empty";
  return cart.lines.map((l) => `${l.productId}: ${l.quantity}`).join(", ");
}

async function track<T>(work: () => Promise<T>): Promise<T> {
  busy += 1;
  try {
    return await work();
  } finally {
    busy -= 1;
  }
}

export function isStoreIdle(): boolean {
  return busy === 0;
}

export function noteClick(trace: number): void {
  click = trace;
  setTimeout(() => {
    if (click === trace) click = null;
  }, 0);
}

export function screenCause(): number | null {
  return shownBy;
}

export function takeRequester(): number | null {
  const by = requester;
  requester = null;
  return by;
}

export function noteAnswer(by: number | null, trace: number): void {
  if (by !== null) answers.set(by, trace);
}

function takeAnswer(by: number): number {
  const answer = answers.get(by) ?? by;
  answers.delete(by);
  return answer;
}

export function openCart(store: CartStore): OpenCart {
  const adds: Job[] = [];
  let loading: Job | null = null;
  let current: Job = { sku: null, last: null };

  async function ask<T>(name: string, work: () => Promise<T>): Promise<T> {
    const job = current;
    const call = emitTrace({ layer: "services", piece: "api", label: `cartApi.${name}()`, from: job.last });
    requester = call.id;
    try {
      return await track(work);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const failed = emitTrace({ layer: "services", piece: "api", label: `cartApi.${name}() threw`, detail, tone: "error", from: takeAnswer(call.id) });
      job.last = failed.id;
      throw error;
    } finally {
      const answer = takeAnswer(call.id);
      if (answer !== call.id) job.last = answer;
      current = job;
    }
  }

  const traced: CartStore = {
    load() {
      current = loading ?? adds.shift() ?? current;
      loading = null;
      const adding = current.sku !== null;
      const label = adding ? "addToCart: store.load()" : "cartState.load(): store.load()";
      current.last = emitTrace({ layer: "logic", piece: adding ? "usecase" : "state", label, from: current.last }).id;
      return ask("load", () => store.load());
    },
    save(cart) {
      const { sku } = current;
      if (sku) current.last = emitTrace({ layer: "logic", piece: "rules", label: `addProduct(${sku}): ok`, from: current.last }).id;
      current.last = emitTrace({ layer: "logic", piece: "usecase", label: `store.save(${plural(cart.lines.length, "line")})`, from: current.last }).id;
      return ask("save", () => store.save(cart));
    },
  };

  function traceView(view: CartView): void {
    const from = current.last;
    if (!view.refused) {
      shownBy = emitTrace({ layer: "logic", piece: "state", label: `cartState: ${describe(view.cart)}`, tone: "return", from }).id;
      return;
    }
    const sku = view.refused.productId;
    const rule = emitTrace({ layer: "logic", piece: "rules", label: `addProduct(${sku}): out of stock`, tone: "error", from });
    shownBy = emitTrace({ layer: "logic", piece: "state", label: `cartState: refused ${sku}`, tone: "error", from: rule.id }).id;
  }

  const inner = createCartState(traced);
  const close = inner.subscribe(() => traceView(inner.get()));
  const cart: CartState = {
    ...inner,
    add(product) {
      const call = emitTrace({ layer: "presentation", piece: "hook", label: `useCart().add(${product.id})`, from: click });
      adds.push({ sku: product.id, last: call.id });
      return track(() => inner.add(product));
    },
    load() {
      loading = { sku: null, last: null };
      return track(() => inner.load());
    },
  };
  return { cart, close };
}
