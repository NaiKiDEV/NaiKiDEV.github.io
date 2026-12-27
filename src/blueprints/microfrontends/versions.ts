import { svg } from "../kit/sheets";
import type { CellTone, DrawPart } from "../kit/types";

const CELL = 24;
const PITCH = 32;
const HEAD = 17;
const LABEL = 48;

interface Stored {
  readonly version: string;
  readonly live: boolean;
  readonly tone?: CellTone;
}

export interface Shelf {
  readonly columns: readonly string[];
  readonly rows: readonly { readonly label?: string; readonly whole: boolean; readonly live: boolean; readonly tone?: CellTone; readonly cells: readonly (Stored | null)[] }[];
}

function shelfHeight(rows: number): number {
  return HEAD + rows * PITCH - (PITCH - CELL);
}

export function shelfPart(shelf: Shelf, rows: number, id = "files"): DrawPart {
  return { kind: "draw", id, h: shelfHeight(rows), state: shelf, draw: (host, w, _h, before) => draw(host, shelf, w, before as Shelf | undefined) };
}

function text(x: number, y: number, value: string, tone?: CellTone): SVGTextElement {
  const el = svg("text", { x, y, "text-anchor": "middle" }, value);
  if (tone) el.dataset.tone = tone;
  return el;
}

function box(x: number, y: number, w: number, live: boolean, tone?: CellTone): SVGRectElement {
  const el = svg("rect", { x: x + 0.5, y: y + 0.5, width: w - 1, height: CELL - 1, rx: 2 });
  if (tone) el.dataset.tone = tone;
  el.style.fill = live && tone ? "color-mix(in srgb, var(--tone) 14%, transparent)" : "none";
  el.style.stroke = live ? "var(--tone, rgb(236 232 223 / 0.75))" : "var(--line-strong)";
  if (!live) el.setAttribute("stroke-dasharray", "3 3");
  return el;
}

function draw(host: SVGGElement, shelf: Shelf, w: number, before: Shelf | undefined): void {
  const labelled = shelf.rows.some((r) => r.label);
  const left = labelled ? LABEL : 0;
  const gap = labelled ? 0 : 8;
  const cell = (w - left - gap * (shelf.columns.length - 1)) / shelf.columns.length;
  const at = (i: number): number => left + i * (cell + gap);
  host.replaceChildren();
  shelf.columns.forEach((name, i) => {
    const el = text(at(i) + cell / 2, 10, name);
    el.style.font = "500 11px var(--sans)";
    el.style.fill = "var(--muted)";
    host.append(el);
  });
  shelf.rows.forEach((row, r) => {
    const y = HEAD + r * PITCH;
    const el = svg("g");
    if (row.whole) {
      el.append(box(0, y, w, row.live, row.tone));
      if (row.label) el.append(text(LABEL / 2 + 1, y + 16, row.label, row.live ? (row.tone ?? "strong") : "muted"));
      const rule = svg("path", { d: row.cells.map((_, i) => `M${Math.round(at(i)) + 0.5} ${y + 4}v${CELL - 8}`).join("") });
      rule.style.stroke = "var(--line-strong)";
      el.append(rule);
    }
    row.cells.forEach((c, i) => {
      if (!c) return;
      if (!row.whole) el.append(box(at(i), y, cell, c.live, c.tone));
      el.append(text(at(i) + cell / 2, y + 16, c.version, c.live ? (c.tone ?? "strong") : "muted"));
    });
    host.append(el);
    if (!before) return;
    const old = before.rows[r];
    row.cells.forEach((c, i) => {
      const was = old?.cells[i];
      if (!c || (was && was.version === c.version && was.live === c.live && was.tone === c.tone)) return;
      if (row.whole && old) return;
      const wash = svg("rect", { class: "bp-wash", x: at(i), y, width: cell, height: CELL });
      wash.dataset.tone = c.tone ?? "strong";
      el.append(wash);
      wash.animate([{ opacity: 0.45 }, { opacity: 0.45, offset: 0.25 }, { opacity: 0 }], { duration: 1300, easing: "ease-out" }).onfinish = () => wash.remove();
    });
    if (!old) el.animate([{ opacity: 0, transform: "translateY(-7px)" }, { opacity: 1, transform: "none" }], { duration: 340, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
  });
}
