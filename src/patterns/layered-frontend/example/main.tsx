import { createRoot } from "react-dom/client";
import { createCartState } from "./logic/cart-state";
import { AddButton } from "./presentation/AddButton";
import { CartContext } from "./presentation/cart-context";
import { CartSummary } from "./presentation/CartSummary";
import { cartApi } from "./services/cart-api";

const mug = { id: "mug", name: "Mug", price: 1200, stock: 2 };

export function start(element: HTMLElement) {
  const cart = createCartState(cartApi);
  void cart.load();
  createRoot(element).render(
    <CartContext value={cart}>
      <AddButton product={mug} />
      <CartSummary />
    </CartContext>,
  );
}
