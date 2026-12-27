import { svg } from "../kit/sheets";
import type { DrawPart } from "../kit/types";
import { crosses, hallOutline, hallShape, indicesOf, ring, runs, squares, stageLine } from "./hall";
import { appear, once, tint } from "./marks";
import type { Attempt, Bound } from "./room";

export interface Copy {
  readonly title: string;
  readonly count: string;
  readonly hall: string;
  readonly bound: Bound;
  readonly refused: boolean;
  readonly label: string;
  readonly attempts: readonly Attempt[];
}

interface Copies {
  readonly heads: readonly [string, string];
  readonly copies: readonly [Copy | null, Copy | null];
}

interface Slot {
  readonly root: SVGGElement;
  readonly title: SVGTextElement;
  readonly count: SVGTextElement;
  readonly absent: SVGPathElement;
  readonly loaded: SVGGElement;
  readonly free: SVGPathElement;
  readonly taken: SVGPathElement;
  readonly changed: SVGGElement;
  readonly bound: SVGPathElement;
  readonly label: SVGTextElement;
  readonly table: SVGGElement;
}

const HALL = hallShape(5.65);
const TOP = 25;
const SECOND = 46;
const TABLE = TOP + HALL.h + 7;
const TITLE_TO_STAGE = 5;
const COPIES_H = Math.ceil(TABLE + 14 + 2 * 14);

const LINE = "rgb(255 178 62 / 0.75)";
const OUTLINE = hallOutline(HALL, 2.5);

function slot(host: SVGGElement, x: number): Slot {
  const root = svg("g", { transform: `translate(${x} 0)` });
  const title = svg("text", { x: 0, y: 10 });
  title.style.fontFamily = "var(--sans)";
  title.style.fontWeight = "500";
  const count = svg("text", { class: "bp-part-count", x: HALL.w, y: 10, "text-anchor": "end" });
  const map = svg("g", { transform: `translate(0 ${TOP})` });
  const absent = svg("path", { fill: "rgb(236 232 223 / 0.24)" });
  const loaded = svg("g");
  const free = svg("path", { fill: "none", stroke: "rgb(236 232 223 / 0.5)", "stroke-width": 0.7 });
  const taken = svg("path", { fill: "rgb(236 232 223 / 0.62)" });
  loaded.append(free, taken);
  const bound = svg("path", { fill: "none", "stroke-width": 1.2 });
  const changed = svg("g");
  const label = svg("text", {});
  map.append(svg("path", { d: stageLine(HALL, TITLE_TO_STAGE), fill: "none", stroke: "var(--line-strong)", "stroke-width": 1.4 }), absent, loaded, bound, changed, label);
  const table = svg("g", { transform: `translate(0 ${TABLE})` });
  root.append(title, count, map, table);
  host.append(root);
  return { root, title, count, absent, loaded, free, taken, changed, bound, label, table };
}

function boundary(copy: Copy): string {
  if (copy.bound === "hall") return OUTLINE;
  if (copy.bound === "none") return "";
  return runs(indicesOf(copy.hall, "-"))
    .map((run) => ring(HALL, run, 1.8))
    .join("");
}

function changedMarks(copy: Copy): SVGPathElement[] {
  const held = svg("path", { d: squares(HALL, copy.hall, "+", 5.2), fill: "var(--bp-write)" });
  const refused = svg("path", { d: crosses(HALL, copy.hall, "x", 6), fill: "none", stroke: "var(--bp-fail)", "stroke-width": 1.7 });
  const released = svg("path", { d: squares(HALL, copy.hall, "o", 4.6), fill: "none", stroke: "var(--bp-event)", "stroke-width": 1.3 });
  return [held, refused, released].filter((el) => el.getAttribute("d"));
}

function paintTable(s: Slot, heads: readonly [string, string], attempts: readonly Attempt[], before: readonly Attempt[] | undefined): void {
  const head = heads.map((text, i) => svg("text", { class: "bp-part-title", x: i * SECOND, y: 10 }, text));
  const rule = svg("line", { x1: 0, x2: HALL.w, y1: 13.5, y2: 13.5, stroke: "var(--line)" });
  const rows = attempts.map((a, i) => {
    const row = svg("g", { transform: `translate(0 ${14 + i * 14})` });
    row.append(svg("text", { x: 0, y: 11 }, a.read));
    const save = svg("text", { x: SECOND, y: 11 }, a.save);
    tint(save, a.tone);
    row.append(save);
    if (before && JSON.stringify(before[i]) !== JSON.stringify(a)) appear(row, 420);
    return row;
  });
  s.table.replaceChildren(...head, rule, ...rows);
}

function paintSlot(s: Slot, copy: Copy | null, heads: readonly [string, string], before: Copy | null | undefined): void {
  s.root.style.opacity = copy ? "1" : "0.45";
  s.title.textContent = copy?.title ?? "";
  s.count.textContent = copy?.count ?? "";
  const hall = copy?.hall ?? "-".repeat(HALL.spots.length);
  if (s.root.dataset.hall !== hall) {
    s.root.dataset.hall = hall;
    s.absent.setAttribute("d", squares(HALL, hall, "-", 1.2));
    s.free.setAttribute("d", squares(HALL, hall, ".", 2.8));
    s.taken.setAttribute("d", squares(HALL, hall, "#", 3.6));
    s.changed.replaceChildren(...(copy ? changedMarks(copy) : []));
    const [first] = runs(indicesOf(hall, "-"));
    const last = copy?.label && first ? HALL.spots[first[first.length - 1]!]! : null;
    s.label.textContent = last ? copy!.label : "";
    if (last) {
      s.label.setAttribute("x", String(last.x + 9));
      s.label.setAttribute("y", String(last.y + 4));
    }
  }
  s.bound.setAttribute("d", copy ? boundary(copy) : "");
  s.bound.setAttribute("stroke", copy?.refused ? "var(--bp-fail)" : LINE);
  paintTable(s, heads, copy?.attempts ?? [], before === undefined ? undefined : (before?.attempts ?? []));
  if (!copy || before === undefined) return;
  if (copy.attempts.length !== (before?.attempts.length ?? 0)) {
    s.loaded.animate([{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0 0)" }], { duration: 460, easing: "cubic-bezier(0.65, 0, 0.35, 1)" });
    s.bound.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 460, easing: "ease-out" });
  } else if (copy.hall !== before?.hall) {
    s.changed.animate([{ opacity: 0 }, { opacity: 1, offset: 0.4 }, { opacity: 0.35, offset: 0.6 }, { opacity: 1 }], { duration: 620, easing: "ease-out" });
  }
  if (copy.refused && !before?.refused) s.bound.animate([{ strokeWidth: 4 }, { strokeWidth: 1.2 }], { duration: 620, easing: "ease-out" });
}

function draw(host: SVGGElement, w: number, state: Copies, before: Copies | undefined): void {
  const slots = once(host, () => [slot(host, 0), slot(host, w - HALL.w)]);
  slots.forEach((s, i) => paintSlot(s, state.copies[i] ?? null, state.heads, before ? (before.copies[i] ?? null) : undefined));
}

export function copiesPart(state: Copies): DrawPart {
  return { kind: "draw", id: "copies", h: COPIES_H, state, draw: (host, w, _h, before) => draw(host, w, state, before as Copies | undefined) };
}

