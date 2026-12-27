import { Ink } from "../kit/ink";
import type { CellFill, CellTone, DrawPart } from "../kit/types";
import { PER_ROW } from "./model";

export interface PlanSeat {
  readonly seat: string;
  readonly fill: CellFill;
  readonly tone?: CellTone;
}

export interface PlanState {
  readonly seats: readonly PlanSeat[];
  readonly focus: string;
  readonly legend: readonly { readonly text: string; readonly fill: CellFill; readonly tone?: CellTone }[];
}

const PITCH = 15;
const LEFT = 13;

export function plan(state: PlanState): DrawPart {
  const rows = Math.ceil(state.seats.length / PER_ROW);
  return { kind: "draw", id: "plan", h: rows * PITCH + (state.legend.length > 0 ? 18 : 0), state, draw: (host, w, _, before) => draw(host, w, state, before as PlanState | undefined) };
}

function draw(host: SVGGElement, w: number, state: PlanState, before: PlanState | undefined): void {
  const ink = new Ink(host, before !== undefined);
  const pitch = (w - LEFT) / PER_ROW;
  const size = Math.min(pitch - 2.5, 20);
  state.seats.forEach((s, i) => {
    const x = LEFT + (i % PER_ROW) * pitch;
    const y = Math.floor(i / PER_ROW) * PITCH;
    if (i % PER_ROW === 0) ink.text(`r${s.seat}`, 0, y + 10, s.seat.slice(0, 1), { tone: "muted" });
    const old = before?.seats[i];
    ink.wash(`w${s.seat}`, x - 3, y - 3, size + 6, 18, before !== undefined && (old?.fill !== s.fill || old.tone !== s.tone), s.tone);
    ink.square(s.seat, x, y, size, 12, s.fill, s.tone);
  });
  const at = state.seats.findIndex((s) => s.seat === state.focus);
  if (at >= 0) {
    const x = LEFT + (at % PER_ROW) * pitch;
    const y = Math.floor(at / PER_ROW) * PITCH;
    ink.put("focus", "rect", { x: x - 2, y: y - 2, width: size + 4, height: 16, rx: 2, fill: "none", style: "stroke:var(--tone, var(--text));stroke-width:1.3" }, state.seats[at]!.tone === "fail" ? "fail" : undefined);
  }
  let x = 0;
  const y = Math.ceil(state.seats.length / PER_ROW) * PITCH + 4;
  for (const item of state.legend) {
    ink.square(`l${item.text}`, x, y + 1, 10, 10, item.fill, item.tone);
    ink.text(`t${item.text}`, x + 15, y + 10, item.text, { title: true });
    x += 15 + item.text.length * 6 + 14;
  }
  ink.done();
}
