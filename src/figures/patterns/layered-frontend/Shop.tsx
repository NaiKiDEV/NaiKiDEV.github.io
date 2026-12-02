import { useEffect, useRef, type MouseEvent, type RefObject } from "react";
import { emitTrace } from "../../../lessons/bus";
import type { Product } from "../../../patterns/layered-frontend/logic/cart";
import type { CartStore } from "../../../patterns/layered-frontend/logic/cart-store";
import { AddButton } from "../../../patterns/layered-frontend/presentation/AddButton";
import { StoreContext } from "../../../patterns/layered-frontend/presentation/store-context";
import { PRODUCTS, money } from "./catalog";
import { flushDecisions, noteAddClick } from "./tracing";

const OUT_OF_STOCK = "No more in stock";

const ICONS: Record<string, string[]> = {
  mug: ["M3 4.5h8v5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z", "M11 6h1.2a1.6 1.6 0 0 1 0 3.2H11"],
  notebook: ["M4 2.5h8a.5.5 0 0 1 .5.5v10a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5z", "M6.2 2.5v11", "M8.4 5.5h2.4"],
  pen: ["M10.8 2.7l2.5 2.5-7.6 7.6-3.3.8.8-3.3z", "M9.4 4.1l2.5 2.5"],
};

function Icon({ id }: { readonly id: string }) {
  return (
    <span className="lf-icon" aria-hidden="true">
      <svg viewBox="0 0 16 16">
        {(ICONS[id] ?? []).map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    </span>
  );
}

function traceClick(event: MouseEvent<HTMLElement>): void {
  const target = event.target as Element;
  const host = target.closest<HTMLElement>("[data-act]");
  if (!host || !target.closest("button")) return;
  const sku = host.dataset.sku ?? "";
  if (host.dataset.act !== "add") return;
  emitTrace({ layer: "presentation", piece: "views", label: `AddButton click (${sku})` });
  noteAddClick(sku);
}

function useButtonText(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const shown = new WeakMap<HTMLButtonElement, string>();
    el.querySelectorAll<HTMLButtonElement>('[data-act="add"] button').forEach((b) => shown.set(b, b.textContent ?? ""));
    const observer = new MutationObserver((records) => {
      const changed = new Set<HTMLButtonElement>();
      for (const r of records) {
        const node = r.target instanceof Element ? r.target : r.target.parentElement;
        const button = node?.closest<HTMLButtonElement>('[data-act="add"] button');
        if (button) changed.add(button);
      }
      for (const button of changed) {
        const text = button.textContent ?? "";
        if (shown.get(button) === text) continue;
        shown.set(button, text);
        const out = text === OUT_OF_STOCK;
        button.toggleAttribute("data-out", out);
        flushDecisions();
        const sku = button.closest<HTMLElement>("[data-sku]")?.dataset.sku ?? "";
        emitTrace({ layer: "presentation", piece: "views", label: `AddButton(${sku}): ${text}`, tone: out ? "error" : "return" });
      }
    });
    observer.observe(el, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [root]);
}

function ProductRow({ product }: { readonly product: Product }) {
  return (
    <li className="lf-product">
      <Icon id={product.id} />
      <span className="lf-name">
        {product.name}
        <span className="lf-price">{money(product.price)}</span>
      </span>
      <span className="lf-stock">{product.stock} in stock</span>
      <span className="lf-actions">
        <span className="lf-act" data-act="add" data-sku={product.id}>
          <AddButton product={product} />
        </span>
      </span>
    </li>
  );
}

export function Shop({ store }: { readonly store: CartStore }) {
  const root = useRef<HTMLDivElement>(null);
  useButtonText(root);

  return (
    <StoreContext value={store}>
      <div className="lf-main" ref={root} onClickCapture={traceClick}>
        <ul className="lf-products">
          {PRODUCTS.map((p) => (
            <ProductRow key={p.id} product={p} />
          ))}
        </ul>
      </div>
    </StoreContext>
  );
}
