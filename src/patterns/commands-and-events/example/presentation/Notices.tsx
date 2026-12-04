import { dismiss } from "../shop/notices";
import { useShop } from "./shop-context";
import { useStore } from "./use-store";

export function Notices() {
  const { notices } = useShop();
  const list = useStore(notices, (s) => s.list);
  return (
    <ol aria-live="polite">
      {list.map((n) => (
        <li key={n.id}>
          {n.text}
          <button
            type="button"
            onClick={() => void notices.queue(dismiss, n.id)}
          >
            Dismiss
          </button>
        </li>
      ))}
    </ol>
  );
}
