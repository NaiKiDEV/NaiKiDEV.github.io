import { choiceValues, onChoice } from "../kit/client";
import { START, render } from "./locale";

const root = document.querySelector<HTMLElement>('[data-specimen="formats"]');
const app = root?.querySelector<HTMLElement>("[data-app]");

if (root && app) {
  const paint = () => {
    const values = choiceValues(root);
    const r = render(values.locale ?? START.locale, values.zone ?? START.zone);
    app.lang = r.lang;
    const text: Record<string, string> = { title: r.title, show: r.show, performance: r.performance, seats: r.seats, total: r.total, ordered: r.ordered };
    for (const el of app.querySelectorAll<HTMLElement>("[data-f]")) el.textContent = text[el.dataset.f ?? ""] ?? "";
    for (const el of app.querySelectorAll<HTMLElement>("[data-l]")) el.textContent = r.labels[el.dataset.l as keyof typeof r.labels] ?? "";
  };

  onChoice(root, paint);
  paint();
}
