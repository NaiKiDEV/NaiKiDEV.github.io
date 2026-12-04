import { total } from "../logic/rules";
import { useCart } from "./use-cart";

export function CartSummary() {
  const { cart, failed } = useCart();
  return (
    <footer>
      {failed && <p role="alert">The cart didn't save. Try again.</p>}
      <ul>
        {cart.lines.map((line) => (
          <li key={line.productId}>
            {line.productId} ×{line.quantity}
          </li>
        ))}
      </ul>
      <p>Total {(total(cart) / 100).toFixed(2)}</p>
    </footer>
  );
}
