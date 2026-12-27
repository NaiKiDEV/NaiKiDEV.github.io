import type { DrawPart, Part, Row, View } from "../kit/types";
import { Pen } from "../kit/lines";
import { labelOf } from "./layout";
import { CELL, drawMethods, methodCells } from "./methods";
import { LIMIT } from "./model";
import { codeSheet, memory } from "./memory";
import { drawPlugs, priceSheet, ruleSheet } from "./plugs";
import type { Scene, Slot } from "./scene";

const PLACES = 8;
const CHAR = 6.62;
const INDENT = 41;
const LOOP = "for (const seat of seats) this.add(seat);";
const PUSHES = "for (const s of seats) this.seats.push(s);";
const BATCH = "this.seats.push(...seats);";

function checkout(scene: Scene): Part[] {
  const rows: Row[] = scene.refs.map((r) => ({
    key: `${r.id}-${r.as}`,
    cells: [String(r.id), r.as, r.seats ? `${r.seats} seats` : "none", r.note || r.total],
    tone: r.old ? "muted" : r.tone,
    struck: r.old,
  }));
  return [
    {
      kind: "rows",
      id: "refs",
      columns: [{ w: 44, label: "order" }, { w: 136, label: "class" }, { w: 72, label: "seats" }, { w: 100, label: "total", end: true }],
      rows: rows.length ? rows : [{ key: "none", cells: ["", "none yet"], tone: "muted" }],
      max: 2,
    },
  ];
}

function methods(scene: Scene, piece: string): DrawPart {
  const cells = methodCells(scene, piece);
  const state = { cells };
  return {
    kind: "draw",
    id: "methods",
    h: 45,
    state,
    draw(host, _w, _h, was) {
      const before = was as typeof state | undefined;
      const pen = new Pen(host, Boolean(before));
      drawMethods(pen, cells, before?.cells);
      pen.sweep();
    },
  };
}

interface Seats {
  readonly y: number;
  readonly h: number;
  readonly slots: readonly Slot[];
}

const GAP = 6;

function slotLook(slot: Slot | undefined, over: boolean): string {
  if (!slot) return "fill:none;stroke:var(--line-strong);stroke-dasharray:none;opacity:0.6";
  if (slot.state === "refused") return "fill:none;stroke:var(--bp-fail);stroke-dasharray:none;opacity:1";
  if (slot.state === "skipped") return "fill:none;stroke:var(--line-strong);stroke-dasharray:3 3;opacity:1";
  if (slot.state === "asked") return "fill:none;stroke:var(--muted);stroke-dasharray:3 3;opacity:1";
  const color = over ? "var(--bp-fail)" : "var(--bp-write)";
  return `fill:color-mix(in srgb, ${color} 26%, transparent);stroke:${color};stroke-dasharray:none;opacity:1`;
}

function drawSeats(pen: Pen, w: number, at: Seats, before: Seats | undefined): void {
  const size = (w - GAP * (PLACES - 1) - GAP) / PLACES;
  const xOf = (i: number): number => i * (size + GAP) + (i >= LIMIT ? GAP : 0);
  const top = at.y + 20;
  const stored = at.slots.filter((s) => s.state === "in").length;
  const refused = at.slots.some((s) => s.state === "refused");
  const over = stored > LIMIT;
  pen.text("seats", 0, at.y + 11, "seats", { title: true });
  pen.text("stored", INDENT, at.y + 11, stored ? `${stored} stored` : "none stored", { tone: over ? "fail" : stored ? "write" : "muted" });
  for (let i = 0; i < PLACES; i++) {
    const slot = at.slots[i];
    const was = before?.slots[i];
    const x = xOf(i);
    pen.put("rect", `place-${i}`, {
      x: x + 0.5,
      y: top + 0.5,
      width: size - 1,
      height: at.h - 1,
      style: `fill:none;stroke:var(--muted);stroke-dasharray:3 3;opacity:${slot?.state === "in" || slot?.state === "asked" ? 1 : 0}`,
    });
    const box = pen.put("rect", `slot-${i}`, { x: x + 0.5, y: top + 0.5, width: size - 1, height: at.h - 1, style: slotLook(slot, i >= LIMIT) });
    const tone = !slot || slot.state === "skipped" ? "muted" : slot.state === "refused" || (slot.state === "in" && i >= LIMIT) ? "fail" : slot.state === "in" ? "strong" : undefined;
    const refusedHere = slot?.state === "refused";
    const middle = top + at.h / 2 + 4;
    const label = pen.text(`name-${i}`, x + size / 2, refusedHere ? middle - 7 : middle, slot?.name ?? "", { middle: true, tone });
    if (refusedHere) {
      const [cx, cy] = [x + size / 2, middle + 5];
      pen.line(`cross-${i}`, `M${cx - 4} ${cy - 4}L${cx + 4} ${cy + 4}M${cx + 4} ${cy - 4}L${cx - 4} ${cy + 4}`, "stroke:var(--bp-fail);stroke-width:1.6");
    }
    if (before && slot?.state === "in" && was?.state !== "in") for (const el of [box, label]) pen.enter(el, 0, -10);
  }
  const edge = xOf(LIMIT) - GAP;
  const alert = over || refused;
  pen.line("limit", `M${edge} ${top - 4}V${top + at.h + 4}`, `stroke:${alert ? "var(--bp-fail)" : "var(--muted)"};stroke-width:1.4`);
  pen.text("limit-text", edge, at.y + 11, `online limit ${LIMIT}`, { middle: true, tone: alert ? "fail" : undefined });
}

function drawSource(pen: Pen, y: number, loop: string, oneStep: boolean, changed: boolean): void {
  const from = INDENT;
  const to = from + loop.length * CHAR;
  pen.text("method", 0, y, "addAll", { title: true });
  pen.text("loop", from, y, loop, { tone: oneStep ? "muted" : undefined });
  if (!oneStep) return;
  pen.line("loop-cut", `M${from} ${y - 3.5}H${to}`, "stroke:var(--bp-fail);stroke-width:1.2");
  const batch = pen.text("batch", from, y + 15, BATCH, { tone: "strong" });
  if (changed) pen.enter(batch, 0, -6);
}

function order(scene: Scene, h: number): DrawPart {
  const { variant, oneStep } = scene;
  const named = (piece: string | null): string | null => (piece ? labelOf(variant, piece) : null);
  const parts = variant === "parts";
  const state = {
    cells: methodCells(scene, "order"),
    oneStep,
    seats: { y: parts ? 84 : 92, h: parts ? 30 : 54, slots: scene.slots.map((s) => ({ ...s })) },
    plugs: parts ? { y: h - 32, h: 32, rule: named(scene.rule), pricing: named(scene.pricing) } : null,
  };
  return {
    kind: "draw",
    id: "order",
    h,
    state,
    draw(host, w, _h, was) {
      const before = was as typeof state | undefined;
      const pen = new Pen(host, Boolean(before));
      drawMethods(pen, state.cells, before?.cells);
      drawSource(pen, CELL + 18, parts ? PUSHES : LOOP, oneStep, Boolean(before) && before?.oneStep !== oneStep);
      drawSeats(pen, w, state.seats, before?.seats);
      if (state.plugs) drawPlugs(pen, state.plugs, before?.plugs ?? undefined);
      pen.sweep();
    },
  };
}

export function view(scene: Scene): View {
  const { variant } = scene;
  if (variant === "parts") {
    return {
      checkout: checkout(scene),
      build: [codeSheet(scene)],
      order: [order(scene, 169)],
      online: [ruleSheet(scene)],
      standard: [priceSheet(scene, "standard")],
      member: [priceSheet(scene, "member")],
    };
  }
  const shared = { checkout: checkout(scene), build: [codeSheet(scene)], member: [methods(scene, "member")], online: [methods(scene, "online")], order: [order(scene, 173)], objects: [memory(scene)] };
  return variant === "wrap" ? shared : { ...shared, onlineMember: [methods(scene, "onlineMember")] };
}
