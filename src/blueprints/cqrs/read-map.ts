import type { DrawPart } from "../kit/types";
import { PRICES, isAsync, priceOf, type World } from "./model";
import { cellAt, cellsOf, hall, type Grid } from "./hall";
import { Pen } from "../kit/pen";

interface State {
  readonly cells: string;
  readonly next: string | null;
  readonly nextAt: number;
  readonly head: number;
  readonly at: number | null;
  readonly table: number;
  readonly free: readonly number[];
  readonly hit: number | null;
}

const LIVE: Grid = { x: 0, y: 0, dx: 21.4, dy: 18.6, gap: 3, text: "seat" };
const WIDE: Grid = { x: 0, y: 0, dx: 39.1, dy: 33.4, gap: 3, text: "price" };
const NEXT: Grid = { x: 200, y: 18, dx: 14, dy: 12, gap: 2 };

function draw(host: SVGGElement, w: number, _h: number, state: unknown, previous: unknown): void {
  const s = state as State;
  const before = previous as State | undefined;
  const pen = Pen.on(host, !before);
  const wide = s.at === null;
  const grid = wide ? WIDE : LIVE;
  const switched = Boolean(before && before.next && !s.next && before.table !== s.table);
  hall(pen, "live", s.cells, grid, before?.cells, switched ? (i) => cellAt(i, NEXT) : undefined);
  if (wide) {
    PRICES.forEach((price, i) => {
      const x = (w / PRICES.length) * i;
      const tone = s.hit === price ? "write" : "";
      pen.text(`band${i}`, x, 185, price.toFixed(2), "muted");
      pen.text(`free${i}`, x + 40, 185, `${s.free[i]} free`, tone);
    });
  } else if (s.next) {
    pen.title("name", NEXT.x, 9, `Table ${s.table + 1}`);
    pen.text("place", w, 9, "new", "event", true);
    hall(pen, "next", s.next, NEXT, before?.next ?? undefined);
    pen.text("at", NEXT.x, 91, `position ${s.nextAt} of ${s.head}`, "event");
  } else {
    pen.title("name", NEXT.x, 9, `Table ${s.table}`);
    pen.text("place", w, 9, "live", "", true);
    PRICES.forEach((price, i) => {
      const y = 30 + i * 15;
      pen.text(`band${i}`, NEXT.x, y, price.toFixed(2), "muted");
      pen.text(`free${i}`, w, y, `${s.free[i]} free`, s.hit === price ? "write" : "", true);
    });
    pen.text("at", NEXT.x, 91, "position", "muted");
    pen.text("value", w, 91, String(s.at), "", true);
  }
  pen.finish();
}

export function readMap(w: World): DrawPart {
  const { read, sale } = w;
  const state: State = {
    cells: cellsOf(w, read, w.refill),
    next: w.next ? cellsOf(w, w.next) : null,
    nextAt: w.next?.position ?? 0,
    head: w.head,
    at: isAsync(w.variant) ? read.position : null,
    table: w.table,
    free: PRICES.map((price) => read.free(price)),
    hit: sale && read.has(sale.seat) ? priceOf(sale.seat) : null,
  };
  return { kind: "draw", id: "map", h: isAsync(w.variant) ? 93 : 190, state, draw: (host, width, height, before) => draw(host, width, height, state, before) };
}
