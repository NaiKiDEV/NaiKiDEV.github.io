import type { MouseEvent } from "react";
import { emitTrace } from "../../../pattern-kit/bus";
import type { Product } from "../example/logic/cart";
import { AddButton } from "../example/presentation/AddButton";
import { PRODUCTS, money } from "./catalog";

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
  if (!host || host.dataset.act !== "add" || !target.closest("button")) return;
  emitTrace({ layer: "presentation", piece: "views", label: `AddButton click (${host.dataset.sku ?? ""})` });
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

export function Shop() {
  return (
    <div className="lf-main" onClickCapture={traceClick}>
      <ul className="lf-products">
        {PRODUCTS.map((p) => (
          <ProductRow key={p.id} product={p} />
        ))}
      </ul>
    </div>
  );
}
