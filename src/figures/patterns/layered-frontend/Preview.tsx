import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { emitTrace, useLesson } from "../../../lessons/bus";
import { cartApi } from "../../../patterns/layered-frontend/services/cart-api";
import { useReducedMotion } from "../../kit/tape/useTape";
import { describeLines, money, productOf, type ServerLine } from "./catalog";
import { watchEntries } from "./entry";
import { isPlay, runPlay } from "./play";
import { resetServer, serverSnapshot, subscribeServer, type ServerSnapshot } from "./server";
import { Shop } from "./Shop";
import { tracedStore } from "./tracing";
import "./preview.css";

const STORE = tracedStore(cartApi);
const PLAY_DELAY_MS = 600;

watchEntries();

function isOver(line: ServerLine): boolean {
  return line.qty > (productOf(line.sku)?.stock ?? Infinity);
}

function totalOf(lines: readonly ServerLine[]): number {
  return lines.reduce((sum, l) => sum + (productOf(l.sku)?.price ?? 0) * l.qty, 0);
}

function useScreenTrace(server: ServerSnapshot): void {
  const shown = useRef(server.lines);
  useLayoutEffect(() => {
    if (shown.current === server.lines) return;
    shown.current = server.lines;
    if (server.cause !== "request") return;
    const over = server.lines.some(isOver);
    emitTrace({
      layer: "presentation",
      piece: "views",
      label: `cart: ${describeLines(server.lines)}`,
      tone: over ? "error" : "return",
    });
  }, [server.lines, server.cause]);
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

function Summary({ server, onReset }: { readonly server: ServerSnapshot; readonly onReset: () => void }) {
  const { lines } = server;
  return (
    <footer className="lf-summary">
      <ul className="lf-lines" aria-label="Cart">
        {lines.length === 0 && <li className="lf-line is-empty">Cart is empty</li>}
        {lines.map((l) => (
          <li key={l.sku} className={isOver(l) ? "lf-line is-over" : "lf-line"}>
            {productOf(l.sku)?.name ?? l.sku}
            <span className="lf-qty">×{l.qty}</span>
          </li>
        ))}
      </ul>
      <span className="lf-total">
        Total <strong>{money(totalOf(lines))}</strong>
      </span>
      <button type="button" className="lf-reset" onClick={onReset}>
        Reset
      </button>
    </footer>
  );
}

export default function Preview() {
  const { step } = useLesson();
  const server = useSyncExternalStore(subscribeServer, serverSnapshot);
  const reduced = useReducedMotion();
  const [reloads, setReloads] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  useScreenTrace(server);

  useEffect(() => {
    const el = root.current;
    const name = step.play;
    if (!el || !name || !isPlay(name)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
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

  function reset(): void {
    resetServer();
    setReloads((n) => n + 1);
  }

  const count = server.lines.reduce((sum, l) => sum + l.qty, 0);
  const key = `${step.entry}-${reloads}`;

  return (
    <div className="lf" ref={root}>
      <header className="lf-head">
        <span className="lf-brand">Shop</span>
        <span className="lf-cart" aria-label={`${count} in cart`}>
          <CartIcon />
          <span className="lf-count">{count}</span>
        </span>
      </header>
      <Shop key={key} store={STORE} />
      <Summary server={server} onReset={reset} />
    </div>
  );
}
