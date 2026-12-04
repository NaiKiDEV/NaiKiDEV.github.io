import { useEffect, useRef, useState } from "react";
import { clearTraces, useLesson } from "../../../pattern-kit/bus";
import { useReducedMotion } from "../../../figures/kit/tape/useTape";
import type { CartState } from "../example/logic/cart-state";
import { CartContext } from "../example/presentation/cart-context";
import { CartSummary } from "../example/presentation/CartSummary";
import { useCart } from "../example/presentation/use-cart";
import { cartApi } from "../example/services/cart-api";
import { watchEntries } from "./entry";
import { isPlay, runPlay } from "./play";
import { useScreenTrace } from "./screen";
import { resetServer } from "./server";
import { Shop } from "./Shop";
import { openCart, tracedStore, type OpenCart } from "./tracing";
import "./preview.css";

const STORE = tracedStore(cartApi);
const PLAY_DELAY_MS = 600;

watchEntries();

interface CartSession {
  readonly cart: CartState;
  restart(): Promise<void>;
}

function useCartSession(): CartSession {
  const [session, setSession] = useState<OpenCart>(() => openCart(STORE));
  const current = useRef(session);
  const latest = useRef(0);

  useEffect(() => {
    void current.current.cart.load();
    return () => current.current.close();
  }, []);

  async function restart(): Promise<void> {
    latest.current += 1;
    const ticket = latest.current;
    resetServer();
    const next = openCart(STORE);
    try {
      await next.cart.load();
    } catch {
      next.close();
      return;
    }
    if (ticket !== latest.current) {
      next.close();
      return;
    }
    current.current.close();
    current.current = next;
    setSession(next);
  }

  return { cart: session.cart, restart };
}

function CartIcon() {
  return (
    <svg className="lf-cart-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M1.5 2.5h2l1.6 7.2a1 1 0 0 0 1 .8h5.6a1 1 0 0 0 1-.8l1-4.7H4.2" />
      <circle cx="6.6" cy="13" r="1" />
      <circle cx="11.6" cy="13" r="1" />
    </svg>
  );
}

function CartBadge() {
  const { cart } = useCart();
  const count = cart.lines.reduce((sum, l) => sum + l.quantity, 0);
  return (
    <span className="lf-cart" aria-label={`${count} in cart`}>
      <CartIcon />
      <span key={count} className="lf-count">
        {count}
      </span>
    </span>
  );
}

export default function Preview() {
  const { step } = useLesson();
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const { cart, restart } = useCartSession();
  useScreenTrace(root);

  useEffect(() => {
    const el = root.current;
    const name = step.play;
    if (!el || !name || !isPlay(name)) return;
    void restart();
    const controller = new AbortController();
    const timer = setTimeout(() => {
      clearTraces();
      void runPlay(name, {
        root: el,
        reduced,
        signal: controller.signal,
      });
    }, PLAY_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [step.entry]);

  return (
    <CartContext value={cart}>
      <div className="lf" ref={root}>
        <header className="lf-head">
          <span className="lf-brand">Shop</span>
          <CartBadge />
        </header>
        <Shop />
        <div className="lf-summary">
          <CartSummary />
          <button type="button" className="lf-reset" onClick={() => void restart()}>
            Reset
          </button>
        </div>
      </div>
    </CartContext>
  );
}
