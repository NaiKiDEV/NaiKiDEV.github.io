import { createRoot } from "react-dom/client";
import { cartApi } from "./services/cart-api";
import { AddButton } from "./presentation/AddButton";
import { StoreContext } from "./presentation/store-context";

const product = { id: "mug", name: "Mug", price: 1200, stock: 2 };

export function start(element: HTMLElement) {
  createRoot(element).render(
    <StoreContext value={cartApi}>
      <AddButton product={product} />
    </StoreContext>,
  );
}
