import { choiceValues, onChoice } from "../kit/client.ts";
import { needOf, walk, type ProductId } from "./needs.ts";

const fig = document.querySelector<HTMLElement>('[data-specimen="need"]');

function setText(node: Element | null, value: string): void {
  if (node && node.textContent !== value) node.textContent = value;
}

if (fig) {
  const toggles = [...fig.querySelectorAll<HTMLButtonElement>("[data-product]")];

  const products = (): ProductId[] =>
    toggles.filter((t) => t.getAttribute("aria-pressed") === "true").map((t) => t.dataset.product as ProductId);

  const render = () => {
    const need = needOf(choiceValues(fig).need ?? "");
    const w = walk(need, products());
    fig.querySelectorAll<HTMLElement>("[data-q]").forEach((q, i) => {
      q.dataset.state = w.answers[i] === null ? "off" : "on";
      q.dataset.answer = w.answers[i] ?? "";
      setText(q.querySelector("[data-reply]"), w.details[i] ?? "");
    });
    for (const o of fig.querySelectorAll<HTMLElement>("[data-outcome]")) o.dataset.state = o.dataset.outcome === w.outcome ? "end" : "off";
    for (const v of fig.querySelectorAll<HTMLElement>("[data-view]")) v.dataset.active = v.dataset.view === need.id ? "true" : "false";
    setText(fig.querySelector("[data-home]"), w.home);
  };

  onChoice(fig, (detail) => {
    if (detail.name === "need") {
      const need = needOf(detail.value);
      for (const t of toggles) t.setAttribute("aria-pressed", need.products.includes(t.dataset.product as ProductId) ? "true" : "false");
    }
    render();
  });

  for (const t of toggles) {
    t.addEventListener("click", () => {
      if (t.disabled) return;
      t.setAttribute("aria-pressed", t.getAttribute("aria-pressed") === "true" ? "false" : "true");
      render();
    });
  }
}
