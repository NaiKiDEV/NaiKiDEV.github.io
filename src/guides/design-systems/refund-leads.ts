import { LIGHT_EVENT } from "../kit/client.ts";
import { boxIn, drawLeads, textIn, type Lead } from "../kit/leaders.ts";

const root = document.querySelector<HTMLElement>('[data-specimen="refund"] [data-mirror]');
const svg = root?.querySelector<SVGSVGElement>("[data-leaders]");
const form = root?.querySelector<HTMLElement>("[data-refund]");

const SLOTS = 6;
const TEXT = new Set(["LEGEND", "LABEL", "P"]);

if (root && svg && form) {
  const lines = (ids: readonly string[]): Lead[] => {
    const host = root.getBoundingClientRect();
    const card = boxIn(host, form);
    const row = ids.map((id) => root.querySelector(`[data-term="${id}"]`)).find(Boolean);
    const at = boxIn(host, row ?? null);
    const open = Boolean(form.querySelector("[data-dialog]:not([hidden])"));
    if (!card || !at || at.left < card.right) return [];
    const parts = [...form.parentElement!.querySelectorAll<HTMLElement>("[data-part].is-lit")].filter((part) => open === Boolean(part.closest("[data-dialog]")));
    const found = parts.flatMap((part) => {
      const box = part.textContent?.trim() || part.children.length || part.matches("select") ? (TEXT.has(part.tagName) ? textIn(host, part) : boxIn(host, part)) : null;
      if (!box) return [];
      const lane = (card.right + at.left) / 2;
      const y = part === form ? card.top + 22 : box.midY;
      return [[{ x: part === form ? card.right : Math.min(box.right + 5, card.right), y }, { x: lane, y }, { x: lane, y: at.midY }, { x: at.left - 1, y: at.midY }]];
    });
    return found.slice(0, SLOTS).map((points, i) => ({ id: `line-${i}`, points }));
  };

  document.addEventListener(LIGHT_EVENT, (event) => {
    const ids = (event as CustomEvent<readonly string[]>).detail.filter((id) => id.startsWith("r-"));
    const found = ids.length ? lines(ids) : [];
    const all = Array.from({ length: SLOTS }, (_, i) => found[i] ?? { id: `line-${i}`, points: null });
    drawLeads(svg, all, boxIn(root.getBoundingClientRect(), form));
    for (const g of svg.querySelectorAll(".gd-lead")) g.classList.add("is-lit");
  });
}
