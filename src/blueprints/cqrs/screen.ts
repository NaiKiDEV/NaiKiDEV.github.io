import type { DrawPart } from "../kit/types";
import { cellsOf, hall, swatch, type Grid } from "./hall";
import type { Request, World } from "./model";
import { EASE_OUT, Pen } from "../kit/pen";

interface State {
  readonly cells: string;
  readonly requests: readonly Request[];
}

const GRID: Grid = { x: 290, y: 0, dx: 12.5, dy: 10.4, gap: 2 };
const LEFT = 104;
const RIGHT = 268;
const LEGEND = 0;

function draw(host: SVGGElement, s: State, before: State | undefined): void {
  const pen = Pen.on(host, !before);
  hall(pen, "screen", s.cells, GRID, before?.cells);
  s.requests.forEach((r, i) => {
    const y = 12 + i * 17;
    const old = before?.requests[i];
    const text = pen.text(`text${i}`, LEFT, y, r.text);
    const reply = pen.text(`reply${i}`, RIGHT, y, r.reply || "waiting", r.tone, true);
    if (before && !old) pen.move(text, [{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: EASE_OUT });
    if (before && old?.reply !== r.reply) pen.move(reply, [{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: EASE_OUT });
  });
  if (s.requests.length === 0) pen.text("none", LEFT, 12, "no request yet", "muted");
  swatch(pen, "free", "0", LEGEND, 12, "free");
  swatch(pen, "sold", "1", LEGEND, 29, "sold");
  swatch(pen, "sale", "n", LEGEND, 46, "this sale");
  pen.finish();
}

export function screen(w: World): DrawPart {
  const state: State = { cells: cellsOf(w, w.screen), requests: w.requests.map((r) => ({ ...r })) };
  return { kind: "draw", id: "screen", h: 51, state, draw: (host, _width, _height, before) => draw(host, state, before as State | undefined) };
}
