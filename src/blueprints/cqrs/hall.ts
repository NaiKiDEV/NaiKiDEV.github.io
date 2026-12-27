import { EASE_OUT, INK, type Pen } from "../kit/pen";
import { PER_ROW, SEATS, priceOf, type SeatMap, type World } from "./model";

export interface Grid {
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
  readonly gap: number;
  readonly text?: "seat" | "price";
}

interface Look {
  readonly fill: string;
  readonly stroke: string;
  readonly dash?: string;
  readonly ink?: string;
}

const LOOKS: Readonly<Record<string, Look>> = {
  ".": { fill: "none", stroke: INK.faint, dash: "1.5 2.5" },
  "0": { fill: "none", stroke: INK.line },
  "1": { fill: INK.fill, stroke: "none" },
  n: { fill: INK.write, stroke: "none", ink: "var(--bg)" },
  x: { fill: "none", stroke: INK.fail, dash: "3 2", ink: INK.fail },
  p: { fill: "url(#bp-dots-write)", stroke: INK.write, dash: "3 2", ink: INK.write },
  s: { fill: "url(#bp-dots-muted)", stroke: INK.muted, dash: "3 2" },
  f: { fill: "none", stroke: INK.muted, dash: "3 2" },
};

const EMPTY = ".".repeat(SEATS.length);

export function cellsOf(w: World, map: SeatMap | null, copy: SeatMap | null = null): string {
  if (!map) return EMPTY;
  const selling = w.tx?.state === "open";
  return SEATS.map((seat) => {
    if (copy && !selling) return copy.has(seat) ? "s" : "f";
    if (copy?.has(seat) && !map.has(seat)) return "p";
    if (w.sale?.seat === seat) return map.has(seat) ? "n" : "x";
    return map.has(seat) ? "1" : "0";
  }).join("");
}

export const cellAt = (i: number, g: Grid): { x: number; y: number } => ({ x: g.x + (i % PER_ROW) * g.dx, y: g.y + Math.floor(i / PER_ROW) * g.dy });

export function swatch(pen: Pen, name: string, kind: string, x: number, y: number, label: string): void {
  const look = LOOKS[kind]!;
  pen.put(`${name}-box`, "rect", { x: x + 0.5, y: y - 7.5, width: 9, height: 7, rx: 1, style: `fill:${look.fill};stroke:${look.stroke};stroke-dasharray:${look.dash ?? "none"}` });
  pen.text(`${name}-label`, x + 17, y, label, "muted");
}

export function hall(pen: Pen, name: string, cells: string, g: Grid, before?: string, from?: (i: number) => { x: number; y: number }): void {
  const w = g.dx - g.gap;
  const h = g.dy - g.gap;
  SEATS.forEach((seat, i) => {
    const look = LOOKS[cells[i]!]!;
    const at = cellAt(i, g);
    const el = pen.put(`${name}${i}`, "rect", {
      x: at.x + 0.5,
      y: at.y + 0.5,
      width: w - 1,
      height: h - 1,
      rx: 1,
      style: `fill:${look.fill};stroke:${look.stroke};stroke-dasharray:${look.dash ?? "none"};transform-box:fill-box;transform-origin:center`,
    });
    if (from) {
      const start = from(i);
      pen.arrive(el, start.x - at.x, start.y - at.y, i * 7);
    } else if (before && before[i] !== cells[i]) {
      pen.move(el, [{ transform: "scale(1.7)", opacity: 0.5 }, { transform: "none", opacity: 1 }], { duration: 460, easing: EASE_OUT });
    }
    if (!g.text) return;
    const style = look.ink ? `fill:${look.ink}` : cells[i] === "0" || cells[i] === "." ? "fill:var(--muted)" : "";
    const middle = at.x + w / 2;
    pen.put(`${name}t${i}`, "text", { x: middle, y: g.text === "price" ? at.y + h / 2 - 2.5 : at.y + h / 2 + 4, "text-anchor": "middle", style }, seat);
    if (g.text === "price") pen.put(`${name}p${i}`, "text", { x: middle, y: at.y + h / 2 + 10.5, "text-anchor": "middle", style }, priceOf(seat).toFixed(0));
  });
}
