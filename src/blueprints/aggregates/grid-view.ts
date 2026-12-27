import { svg } from "../kit/sheets";
import type { CellTone, DrawPart } from "../kit/types";
import { flash, glyph, glyphTone, tint, type Glyph } from "./marks";

interface GridCell {
  readonly text: string;
  readonly tone?: CellTone;
  readonly glyph?: Glyph;
  readonly tag?: string;
  readonly name?: boolean;
}

export interface GridRow {
  readonly key: string;
  readonly cells: readonly GridCell[];
  readonly struck?: boolean;
}

export interface Grid {
  readonly xs: readonly number[];
  readonly heads?: readonly string[];
  readonly headH: number;
  readonly pitch: number;
  readonly rows: readonly GridRow[];
}

const CHAR = 6.62;
const GLYPH = 13;

function fillRow(el: SVGGElement, row: GridRow, grid: Grid, w: number): void {
  const parts: SVGElement[] = [];
  row.cells.forEach((cell, i) => {
    let x = grid.xs[i] ?? 0;
    if (cell.tag) {
      const tag = svg("text", { x, y: 11 }, cell.tag);
      tag.dataset.tone = "muted";
      parts.push(tag);
      x += (cell.tag.length + 1) * CHAR;
    }
    if (cell.glyph) {
      parts.push(glyph(cell.glyph, x, 3));
      x += GLYPH;
    }
    const text = svg("text", { x, y: 11 }, cell.text);
    tint(text, cell.tone ?? (cell.glyph ? glyphTone(cell.glyph) : undefined));
    if (cell.name) text.style.fontFamily = "var(--sans)";
    parts.push(text);
  });
  if (row.struck) parts.push(svg("line", { class: "bp-strike", x1: 0, x2: w, y1: 7.5, y2: 7.5 }));
  el.replaceChildren(...parts);
}

function draw(host: SVGGElement, w: number, grid: Grid, before: Grid | undefined): void {
  const heads = (grid.heads ?? []).map((text, i) => svg("text", { class: "bp-part-title", x: grid.xs[i] ?? 0, y: 10 }, text));
  const rule = grid.heads ? [svg("line", { x1: 0, x2: w, y1: grid.headH - 2.5, y2: grid.headH - 2.5, stroke: "var(--line)" })] : [];
  const old = new Map((before?.rows ?? []).map((r) => [r.key, JSON.stringify(r)]));
  const rows = grid.rows.map((row, i) => {
    const el = svg("g", { transform: `translate(0 ${grid.headH + i * grid.pitch})` });
    fillRow(el, row, grid, w);
    if (before && old.get(row.key) !== JSON.stringify(row)) {
      const last = [...row.cells].reverse().find((c) => c.glyph ?? c.tone);
      flash(el, { x: -3, y: -1, w: w + 6, h: grid.pitch }, last?.glyph ? glyphTone(last.glyph) : last?.tone);
    }
    return el;
  });
  host.replaceChildren(...heads, ...rule, ...rows);
}

export function gridPart(id: string, grid: Grid, max = grid.rows.length): DrawPart {
  return {
    kind: "draw",
    id,
    h: grid.headH + max * grid.pitch,
    state: grid,
    draw: (host, w, _h, before) => draw(host, w, grid, before as Grid | undefined),
  };
}
