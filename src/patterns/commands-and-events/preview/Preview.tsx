import { useEffect, useRef } from "react";
import { useLesson } from "../../../pattern-kit/bus";
import { useReducedMotion } from "../../../figures/kit/tape/useTape";
import { Cart } from "../example/presentation/Cart";
import { Notices } from "../example/presentation/Notices";
import { Products } from "../example/presentation/Products";
import { PRODUCTS } from "../example/shop/catalog";
import { ShopContext, useShop } from "../example/presentation/shop-context";
import { useStore } from "../example/presentation/use-store";
import { isPlay, runPlay } from "./play";
import { getSession, openSession, useSession, type Phase } from "./session";
import { traceClick } from "./tracing";
import "./preview.css";

const PLAY_DELAY_MS = 600;

function CartCount() {
  const { cart } = useShop();
  const items = useStore(cart, (s) => s.items);
  const count = Object.values(items).reduce((sum, n) => sum + n, 0);
  return (
    <span className="ce-count" aria-label={`${count} in cart`}>
      <span aria-hidden="true">Cart</span>
      <span key={count} className="ce-count-n">
        {count}
      </span>
    </span>
  );
}

function Body({ phase }: { readonly phase: Phase }) {
  return (
    <>
      <div className="ce-main">
        <div className="ce-products" data-phase={phase}>
          {phase === "ready" ? (
            <Products />
          ) : (
            <ul aria-hidden="true">
              {PRODUCTS.map((p) => (
                <li key={p.id} data-ghost="">
                  <span>{p.name}</span>
                </li>
              ))}
            </ul>
          )}
          {phase === "failed" && <p role="alert">Stock didn't load.</p>}
        </div>
        <div className="ce-cart">
          <Cart />
        </div>
      </div>
      <div className="ce-notices">
        <Notices />
      </div>
    </>
  );
}

export default function Preview() {
  const { step } = useLesson();
  const session = useSession();
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!getSession()) openSession();
  }, []);

  useEffect(() => {
    const el = root.current;
    const name = step.play;
    if (!el || !name || !isPlay(name)) return;
    openSession();
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void runPlay(name, { root: el, reduced, signal: controller.signal });
    }, PLAY_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [step.entry]);

  return (
    <div className="ce" ref={root} onClickCapture={(e) => traceClick(e.target as Element)}>
      {session && (
        <ShopContext value={session.shop}>
          <header className="ce-head">
            <span className="ce-brand">Shop</span>
            <CartCount />
            <button type="button" className="ce-reset" onClick={() => openSession()}>
              Reset
            </button>
          </header>
          <Body phase={session.phase} />
        </ShopContext>
      )}
    </div>
  );
}
