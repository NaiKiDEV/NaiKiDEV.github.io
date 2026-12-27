import { svg } from "../kit/sheets";
import type { DrawPart } from "../kit/types";
import { appear, glyph, tint } from "./marks";

export interface IndexState {
  readonly entries: readonly { readonly seat: string; readonly order: number; readonly fresh: boolean }[];
  readonly refused: { readonly seat: string; readonly order: number } | null;
}

const W = 57;
const GAP = 5;
const H = 20;
const SECOND = 38;
const INDEX_H = SECOND + H + 1;
export const INDEX_CELLS = 5;

function cell(x: number, y: number, text: string, tone: string | undefined, dashed: boolean): SVGGElement {
  const g = svg("g", { transform: `translate(${x} ${y})` });
  const box = svg("rect", { class: "bp-square", x: 0.5, y: 0.5, width: W - 1, height: H - 1, rx: 1 });
  if (dashed) box.setAttribute("stroke-dasharray", "3 2.5");
  g.append(box, svg("text", { x: W / 2, y: 14, "text-anchor": "middle" }, text));
  tint(g, tone);
  return g;
}

function draw(host: SVGGElement, state: IndexState, before: IndexState | undefined): void {
  const place = (i: number): number => i * (W + GAP);
  const old = new Map((before?.entries ?? []).map((e, i) => [e.seat, i]));
  const cells = state.entries.map((e, i) => {
    const el = cell(place(i), 0, `${e.seat} ${e.order}`, e.fresh ? "write" : undefined, false);
    const was = old.get(e.seat);
    if (before && was === undefined) appear(el, 420);
    else if (before && was !== undefined && was !== i) el.animate([{ transform: `translate(${place(was)}px, 0)` }, { transform: `translate(${place(i)}px, 0)` }], { duration: 380, easing: "cubic-bezier(0.65, 0, 0.35, 1)" });
    return el;
  });
  const extra: SVGElement[] = [];
  const at = state.refused ? state.entries.findIndex((e) => e.seat === state.refused!.seat) : -1;
  if (state.refused && at >= 0) {
    const x = place(at);
    const line = svg("line", { x1: x + W / 2, x2: x + W / 2, y1: H + 2, y2: SECOND - 2 });
    line.style.stroke = "var(--bp-fail)";
    extra.push(cell(x, SECOND, `${state.refused.seat} ${state.refused.order}`, "fail", true), line, glyph("fail", x + W / 2 + 5, H + 5));
    if (before && !before.refused) for (const el of extra) appear(el, 420);
  }
  host.replaceChildren(...cells, ...extra);
}

export function indexPart(state: IndexState): DrawPart {
  return { kind: "draw", id: "index", h: INDEX_H, state, draw: (host, _w, _h, before) => draw(host, state, before as IndexState | undefined) };
}
