import type { DrawPart } from "../kit/types";
import { EASE_OUT, INK, Pen } from "../kit/pen";

type RowTone = "write" | "read" | "event" | "muted" | "";

export interface TableRow {
  readonly key: string;
  readonly cells: readonly string[];
  readonly tone?: RowTone;
  readonly open?: boolean;
  readonly touched?: "write" | "read";
}

interface TableColumn {
  readonly w: number;
  readonly end?: boolean;
}

export interface Table {
  readonly id: string;
  readonly title: string;
  readonly count: string;
  readonly columns: readonly TableColumn[];
  readonly rows: readonly TableRow[];
  readonly blocks?: number;
  readonly between?: number;
}

const HEAD = 17;
const widthOf = (t: Table): number => t.columns.reduce((sum, c) => sum + c.w, 0);
const spanOf = (t: Table): number => widthOf(t) * (t.blocks ?? 1) + (t.between ?? 0) * ((t.blocks ?? 1) - 1);

function draw(host: SVGGElement, w: number, h: number, tables: readonly Table[], pitch: number, before: readonly Table[] | undefined): void {
  const pen = Pen.on(host, !before);
  const lines = Math.floor((h - HEAD + 2) / pitch);
  const free = w - tables.reduce((sum, t) => sum + spanOf(t), 0);
  const gap = tables.length > 1 ? free / (tables.length - 1) : 0;
  let left = 0;
  for (const table of tables) {
    const width = widthOf(table);
    const span = spanOf(table);
    pen.title(`${table.id}-title`, left, 10, table.title);
    pen.text(`${table.id}-count`, left + span, 10, table.count, "muted", true);
    pen.put(`${table.id}-rule`, "line", { x1: left, x2: left + span, y1: 14.5, y2: 14.5, style: `stroke:${INK.faint}` });
    const shown = table.blocks ? table.rows : table.rows.slice(-lines);
    const known = new Map(before?.find((t) => t.id === table.id)?.rows.map((r) => [r.key, r]));
    shown.forEach((row, i) => {
      const block = table.blocks ? Math.floor(i / lines) : 0;
      const x = left + block * (width + (table.between ?? 0));
      const y = HEAD + (i - block * lines) * pitch;
      const id = `${table.id}/${row.key}`;
      const moved = before && !known.has(row.key);
      const g = pen.put(id, "g", { transform: `translate(${x} ${y})`, "data-tone": row.tone ?? "" });
      const inner = Pen.on(g);
      inner.put("tint", "rect", { x: -3, y: 0, width: width + 6, height: pitch - 1, style: `fill:${row.touched === "read" ? INK.read : INK.write};opacity:${row.touched ? 0.15 : 0}` });
      const flash = inner.put("wash", "rect", { x: -3, y: 0, width: width + 6, height: pitch - 1, style: `fill:${row.tone === "event" ? INK.event : row.touched === "read" ? INK.read : INK.write};opacity:0` });
      let cx = 0;
      row.cells.forEach((text, c) => {
        const column = table.columns[c]!;
        inner.put(`c${c}`, "text", { x: column.end ? cx + column.w : cx, y: pitch / 2 + 3.5, "text-anchor": column.end ? "end" : "start", style: row.open ? "font-style:italic" : "" }, text);
        cx += column.w;
      });
      inner.finish();
      if (!before) return;
      if (moved) pen.move(g, [{ opacity: 0, transform: `translate(${x}px, ${y - 8}px)` }, { opacity: 1, transform: `translate(${x}px, ${y}px)` }], { duration: 360, easing: EASE_OUT });
      if (moved || JSON.stringify(known.get(row.key)) !== JSON.stringify(row)) pen.wash(flash);
    });
    left += span + gap;
  }
  pen.finish();
}

export function tablesPart(tables: readonly Table[], h: number, pitch = 15): DrawPart {
  return { kind: "draw", id: "tables", h, state: tables, draw: (host, width, height, before) => draw(host, width, height, tables, pitch, before as readonly Table[] | undefined) };
}
