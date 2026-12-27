import { boxIn, drawLeads, textIn, type Box, type Lead } from "../kit/leaders.ts";
import { fan, type Point } from "../kit/wires.ts";
import { PARTS } from "./spec.ts";

interface Named {
  readonly id: string;
  readonly from: readonly Point[];
  readonly row: Box;
}

function leave(id: string, box: Box, right: boolean): Point[] {
  if (id === "a-value") return [{ x: box.midX, y: box.top }, { x: box.midX, y: box.top - 4 }];
  if (id === "a-decrease" && right) return [{ x: box.midX, y: box.bottom }, { x: box.midX, y: box.bottom + 3 }];
  const gap = id === "a-label" || id === "a-message" ? 5 : 0;
  return [{ x: right ? box.right + gap : box.left - gap, y: box.midY }];
}

export function drawAnatomy(layout: HTMLElement): void {
  const svg = layout.querySelector<SVGSVGElement>("[data-leaders]");
  const host = layout.getBoundingClientRect();
  const card = boxIn(host, layout.querySelector(".ds-screen"));
  if (!svg || !card) return;
  const parts = PARTS.map(({ id }) => {
    const el = layout.querySelector(`[data-part="${id}"]`);
    const row = layout.querySelector(`[data-name="${id}"]`);
    const words = id === "a-label" || id === "a-message";
    return { id, row, words, box: words ? textIn(host, el) : boxIn(host, el), at: boxIn(host, row), font: el && words ? getComputedStyle(el).fontSize : "" };
  });
  const named: Named[] = parts.flatMap(({ id, box, at }) => (box && at ? [{ id, row: at, from: leave(id, box, at.left > card.right) }] : []));
  const lanes = new Map<string, number>();
  for (const right of [true, false]) {
    const side = named.filter((n) => n.row.left > card.right === right);
    const share = fan(side.map((n) => ({ from: n.from[n.from.length - 1].y, to: n.row.midY })));
    side.forEach((n, i) => lanes.set(n.id, right ? card.right + (n.row.left - card.right) * share[i] : card.left - (card.left - n.row.right) * share[i]));
  }
  const leads: Lead[] = parts.map(({ id }) => {
    const found = named.find((n) => n.id === id);
    const lane = lanes.get(id);
    if (!found || lane === undefined) return { id, points: null };
    const last = found.from[found.from.length - 1];
    const end = found.row.left > card.right ? found.row.left - 1 : found.row.right + 1;
    return { id, points: [...found.from, { x: lane, y: last.y }, { x: lane, y: found.row.midY }, { x: end, y: found.row.midY }] };
  });
  drawLeads(svg, leads, card);
  for (const { row, words, box, font } of parts) {
    const cell = row?.querySelector("[data-measure]");
    const size = box ? (words ? `${parseFloat(font)}px` : `${Math.round(box.width)} by ${Math.round(box.height)}px`) : "Hidden";
    if (cell && cell.textContent !== size) cell.textContent = size;
    row?.toggleAttribute("data-hidden", !box);
  }
}
