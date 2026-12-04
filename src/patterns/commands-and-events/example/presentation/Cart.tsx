import { PRODUCTS } from "../shop/catalog";
import { useShop } from "./shop-context";
import { useStore } from "./use-store";

export function Cart() {
  const { cart } = useShop();
  const items = useStore(cart, (s) => s.items);
  const lines = PRODUCTS.filter((p) => items[p.id]);
  const total = lines.reduce((sum, p) => sum + p.price * items[p.id]!, 0);
  return (
    <footer>
      <ul>
        {lines.map((p) => (
          <li key={p.id}>
            <span>{items[p.id]}</span> {p.name}
          </li>
        ))}
      </ul>
      <p>Total {(total / 100).toFixed(2)}</p>
    </footer>
  );
}
