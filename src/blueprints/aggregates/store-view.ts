import { svg } from "../kit/sheets";
import type { DrawPart } from "../kit/types";
import type { StoredSeats } from "./common";
import { PER_ROW, ROWS, list } from "./domain";
import { hallOutline, hallShape, ring, rowGap, runs, squares, stageLine } from "./hall";
import { once } from "./marks";
import type { Bound } from "./room";
import { SEATS } from "./seed";

interface StoreState {
  readonly title: string;
  readonly count: string;
  readonly hall: string;
  readonly bound: Bound;
  readonly touched: readonly StoredSeats[];
}

interface Nodes {
  readonly title: SVGTextElement;
  readonly count: SVGTextElement;
  readonly absent: SVGPathElement;
  readonly free: SVGPathElement;
  readonly taken: SVGPathElement;
  readonly held: SVGPathElement;
  readonly bound: SVGPathElement;
  readonly notes: SVGGElement;
}

const HALL = hallShape(8.5);
const LEFT = 13;
const TOP = 28;
const NOTE_X = HALL.w + 14;
const NOTE_GAP = 54;
const STORE_H = Math.ceil(TOP + HALL.h + 2);

function build(host: SVGGElement, w: number): Nodes {
  const title = svg("text", { class: "bp-part-title", x: 0, y: 10 });
  const count = svg("text", { class: "bp-part-count", x: w, y: 10, "text-anchor": "end" });
  const map = svg("g", { transform: `translate(${LEFT} ${TOP})` });
  const letters = [0, 4, 9, 14, 19].map((r) => svg("text", { x: -LEFT, y: HALL.spots[r * PER_ROW]!.y + 4, "data-tone": "muted" }, ROWS[r]!));
  const absent = svg("path", { fill: "rgb(236 232 223 / 0.26)" });
  const free = svg("path", { fill: "none", stroke: "rgb(236 232 223 / 0.44)", "stroke-width": 0.8 });
  const taken = svg("path", { fill: "rgb(236 232 223 / 0.6)" });
  const held = svg("path", { fill: "var(--bp-write)" });
  const bound = svg("path", { fill: "none", stroke: "rgb(255 178 62 / 0.75)", "stroke-width": 1.2 });
  const notes = svg("g");
  map.append(svg("path", { d: stageLine(HALL, 7), fill: "none", stroke: "var(--line-strong)", "stroke-width": 2 }), ...letters, absent, free, taken, bound, held, notes);
  host.append(title, count, map);
  return { title, count, absent, free, taken, held, bound, notes };
}

function note(entry: StoredSeats, i: number, animate: boolean): SVGGElement {
  const g = svg("g");
  const last = SEATS.indexOf(entry.seats[entry.seats.length - 1]!);
  const y = 4 + i * NOTE_GAP;
  const { d, end } = rowGap(HALL, last, i > 0);
  const leader = svg("path", { d: `${d}L${NOTE_X - 6} ${end.y}V${y + 3}H${NOTE_X - 2}`, fill: "none", stroke: "rgb(236 232 223 / 0.55)", "stroke-width": 0.9 });
  const name = svg("text", { x: NOTE_X, y: y + 7, "data-tone": "strong" }, list(entry.seats));
  const holder = svg("text", { x: NOTE_X, y: y + 21, "data-tone": entry.holder === null ? "muted" : "write" }, entry.holder === null ? "free" : String(entry.holder));
  const extra = svg("text", { x: NOTE_X, y: y + 35, "data-tone": "muted" }, entry.note);
  g.append(leader, name, holder, extra);
  if (animate) g.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 480, easing: "ease-out" });
  return g;
}

function boundary(state: StoreState): string {
  if (state.bound === "hall") return hallOutline(HALL, 3);
  const indices = state.touched.flatMap((t) => t.seats.map((s) => SEATS.indexOf(s)));
  if (state.bound === "seats") return indices.map((i) => ring(HALL, [i], 0.4)).join("");
  return runs(indices)
    .map((run) => ring(HALL, run, 0.8))
    .join("");
}

function draw(host: SVGGElement, w: number, state: StoreState, before: StoreState | undefined): void {
  const nodes = once(host, () => build(host, w));
  nodes.title.textContent = state.title;
  nodes.count.textContent = state.count;
  if (host.dataset.hall !== state.hall) {
    host.dataset.hall = state.hall;
    nodes.absent.setAttribute("d", squares(HALL, state.hall, "-", 1.4));
    nodes.free.setAttribute("d", squares(HALL, state.hall, ".", 4.6));
    nodes.taken.setAttribute("d", squares(HALL, state.hall, "#", 5.4));
    nodes.held.setAttribute("d", squares(HALL, state.hall, "+", 6));
    if (before) nodes.held.animate([{ opacity: 0 }, { opacity: 1, offset: 0.4 }, { opacity: 0.3, offset: 0.6 }, { opacity: 1 }], { duration: 700, easing: "ease-out" });
  }
  nodes.bound.setAttribute("d", boundary(state));
  nodes.bound.setAttribute("stroke", state.bound === "none" ? "rgb(236 232 223 / 0.6)" : "rgb(255 178 62 / 0.75)");
  if (before && state.bound === "hall" && before.count !== state.count) nodes.bound.animate([{ strokeWidth: 4 }, { strokeWidth: 1.2 }], { duration: 700, easing: "ease-out" });
  const old = new Set((before?.touched ?? []).map((t) => JSON.stringify(t)));
  nodes.notes.replaceChildren(...state.touched.slice(0, 2).map((t, i) => note(t, i, before !== undefined && !old.has(JSON.stringify(t)))));
}

export function storePart(state: StoreState): DrawPart {
  return { kind: "draw", id: "hall", h: STORE_H, state, draw: (host, w, _h, before) => draw(host, w, state, before as StoreState | undefined) };
}
