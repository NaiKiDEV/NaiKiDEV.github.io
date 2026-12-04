import { addItem } from "../shop/cart";
import { PRODUCTS, type Product } from "../shop/catalog";
import { useShop } from "./shop-context";
import { useStore } from "./use-store";

function ProductRow({ product }: { product: Product }) {
  const { cart, stock } = useShop();
  const left = useStore(stock, (s) => s.left[product.id] ?? 0);
  const holding = useStore(stock, (s) => s.holding === product.id);
  return (
    <li data-product={product.id} aria-busy={holding}>
      <span>{product.name}</span>
      <data value={product.price}>{(product.price / 100).toFixed(2)}</data>
      <small>{holding ? "Holding one" : `${left} left`}</small>
      <button
        type="button"
        disabled={left === 0}
        onClick={() => void cart.queue(addItem, product.id)}
      >
        {left === 0 ? "Sold out" : "Add"}
      </button>
    </li>
  );
}

export function Products() {
  return (
    <ul>
      {PRODUCTS.map((p) => (
        <ProductRow key={p.id} product={p} />
      ))}
    </ul>
  );
}
