import { useEffect, type RefObject } from "react";
import { emitTrace, type TraceTone } from "../../../pattern-kit/bus";
import { screenCause } from "./tracing";

interface Shown {
  readonly key: string;
  readonly label: string;
  readonly tone: TraceTone;
}

const OUT_OF_STOCK = "Sold out";

function summary(root: HTMLElement): Shown[] {
  const list = root.querySelector(".lf-summary footer > ul");
  if (!list) return [];
  const lines = Array.from(list.children, (li) => li.textContent ?? "");
  const label = `CartSummary: ${lines.length > 0 ? lines.join(", ") : "empty"}`;
  return [{ key: "summary", label, tone: "return" }];
}

function badge(root: HTMLElement): Shown[] {
  const count = root.querySelector(".lf-count")?.textContent;
  return count === undefined || count === null ? [] : [{ key: "badge", label: `CartBadge: ${count} in cart`, tone: "return" }];
}

function buttons(root: HTMLElement): Shown[] {
  return Array.from(root.querySelectorAll<HTMLButtonElement>('[data-act="add"] button'), (button) => {
    const text = button.textContent ?? "";
    const out = text === OUT_OF_STOCK;
    button.toggleAttribute("data-out", out);
    const sku = button.closest<HTMLElement>("[data-sku]")?.dataset.sku ?? "";
    return { key: `add:${sku}`, label: `AddButton(${sku}): ${text}`, tone: out ? "error" : "return" };
  });
}

function read(root: HTMLElement): Shown[] {
  return [...summary(root), ...badge(root), ...buttons(root)];
}

function labels(shown: readonly Shown[]): Map<string, string> {
  return new Map(shown.map((s) => [s.key, s.label]));
}

export function useScreenTrace(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let seen = labels(read(el));
    const observer = new MutationObserver(() => {
      const now = read(el);
      for (const s of now) {
        if (seen.get(s.key) !== s.label) emitTrace({ layer: "presentation", piece: "views", label: s.label, tone: s.tone, from: screenCause() });
      }
      seen = labels(now);
    });
    observer.observe(el, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [root]);
}
