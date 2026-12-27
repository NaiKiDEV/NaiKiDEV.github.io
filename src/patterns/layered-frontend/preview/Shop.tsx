import type { MouseEvent } from "react";
import { emitTrace } from "../../../pattern-kit/bus";
import type { Product } from "../example/logic/cart";
import { AddButton } from "../example/presentation/AddButton";
import { useCart } from "../example/presentation/use-cart";
import { PRODUCTS, money } from "./catalog";
import { noteClick } from "./tracing";

function traceClick(event: MouseEvent<HTMLElement>): void {
  const target = event.target as Element;
  const host = target.closest<HTMLElement>("[data-act]");
  if (!host || host.dataset.act !== "add" || !target.closest("button")) return;
  noteClick(emitTrace({ layer: "presentation", piece: "views", label: `AddButton click (${host.dataset.sku ?? ""})`, from: null }).id);
}

function ProductRow({ product }: { readonly product: Product }) {
  const { cart } = useCart();
  const taken = cart.lines.find((line) => line.productId === product.id)?.quantity ?? 0;
  const left = Math.max(product.stock - taken, 0);
  return (
    <li className="lf-product">
      <span className="lf-name">{product.name}</span>
      <span className="lf-leader" aria-hidden="true" />
      <span className="lf-price">{money(product.price)}</span>
      <span className="lf-stock" data-none={left === 0 ? "" : undefined}>
        {left} left
      </span>
      <span className="lf-act" data-act="add" data-sku={product.id}>
        <AddButton product={product} />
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
