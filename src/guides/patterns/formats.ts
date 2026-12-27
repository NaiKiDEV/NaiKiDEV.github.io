import { choiceValues, onChoice } from "../kit/client.ts";
import { boxIn, drawLeads, onBoxChange, textIn, type Lead } from "../kit/leaders.ts";
import { still } from "../kit/motion.ts";
import { fan } from "../kit/wires.ts";
import { START, STORED, render } from "./locale.ts";

const root = document.querySelector<HTMLElement>('[data-specimen="formats"]');
const app = root?.querySelector<HTMLElement>("[data-app]");

if (root && app) {
  const layout = root.querySelector<HTMLElement>("[data-mirror]");
  const svg = root.querySelector<SVGSVGElement>("[data-leaders]");

  const draw = () => {
    if (!layout || !svg) return;
    const host = layout.getBoundingClientRect();
    const card = boxIn(host, app);
    const found = STORED.map(({ part }) => ({
      id: part,
      value: textIn(host, app.querySelector(`[data-part="${part}"] [data-f]`)),
      row: boxIn(host, layout.querySelector(`[data-term="${part}"]`)),
    }));
    if (!card) return;
    const ends = found.map(({ value, row }) => ({ from: value?.midY ?? 0, to: row?.midY ?? 0 }));
    const share = fan(ends);
    const leads: Lead[] = found.map(({ id, value, row }, i) => {
      if (!value || !row || row.left < card.right) return { id, points: null };
      const lane = card.right + (row.left - card.right) * share[i];
      return { id, points: [{ x: value.right + 6, y: value.midY }, { x: lane, y: value.midY }, { x: lane, y: row.midY }, { x: row.left - 1, y: row.midY }] };
    });
    drawLeads(svg, leads, card);
  };

  const write = (el: HTMLElement, value: string) => {
    if (el.textContent === value) return;
    el.textContent = value;
    if (!still()) el.animate([{ opacity: 0.15 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
  };

  const paint = () => {
    const values = choiceValues(root);
    const r = render(values.locale ?? START.locale, values.zone ?? START.zone);
    app.lang = r.lang;
    const text: Record<string, string> = { title: r.title, show: r.show, performance: r.performance, seats: r.seats, total: r.total, ordered: r.ordered };
    for (const el of app.querySelectorAll<HTMLElement>("[data-f]")) write(el, text[el.dataset.f ?? ""] ?? "");
    for (const el of app.querySelectorAll<HTMLElement>("[data-l]")) write(el, r.labels[el.dataset.l as keyof typeof r.labels] ?? "");
    draw();
  };

  onChoice(root, paint);
  paint();
  if (layout) onBoxChange(layout, draw);
}
