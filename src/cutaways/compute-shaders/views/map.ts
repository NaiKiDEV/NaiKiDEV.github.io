import { inside, type Box, type Sheet } from "../../shaders/sheet.ts";
import { compose, type V3 } from "../layout.ts";
import { part, pickFrame, rules, title, type Draw } from "./kit.ts";

export const FILL = 0.92;

export function mapFrame(box: Box, height = Infinity): Box {
  const side = Math.min(box.w, box.h - 22, height);
  return { x: box.x, y: box.y + 20, w: side, h: side };
}

export function halfFrame(box: Box, gap = 18): Box {
  return mapFrame(box, Math.min((box.w - gap) / 2, box.h - 44));
}

export function mapGrid(frame: Box): Box {
  const side = frame.w * FILL;
  return { x: frame.x + (frame.w - side) / 2, y: frame.y + (frame.h - side) / 2, w: side, h: side };
}

export function groupMap(sheet: Sheet, d: Draw, frame: Box, name: string, note = ""): void {
  const g = mapGrid(frame);
  title(sheet, frame.x, frame.y - 20, name, note, frame.w);
  sheet.frame(frame, { tone: "line" });
  if (g.w / d.dispatch[0] >= 7) rules(sheet, g, d.dispatch[0], d.dispatch[1], "bg", 0.55);
  if (d.focus.has("workgroups")) rules(sheet, g, d.dispatch[0], d.dispatch[1], "cyan", 0.8);
  const own = part(g, d.dispatch[0], d.dispatch[1], d.group[0], d.group[1]);
  sheet.frame(own, { tone: "bg", width: 3.5, alpha: 0.75 });
  sheet.frame(own, { tone: "text", width: 1.75 });
}

export function mapHit(d: Draw, frame: Box, x: number, y: number): V3 | null {
  const g = mapGrid(frame);
  if (!inside(g, x, y)) return null;
  return compose([Math.floor(((x - g.x) / g.w) * d.dispatch[0]), Math.floor(((y - g.y) / g.h) * d.dispatch[1]), 0], d.local, d.size);
}

export function laneGrid(sheet: Sheet, d: Draw, b: Box, draw: (cell: Box, index: number) => void): void {
  const cols = d.size[1] > 1 ? d.size[0] : 16;
  const rows = Math.ceil(d.lanes / cols);
  for (let i = 0; i < d.lanes; i++) draw(part(b, cols, rows, i % cols, Math.floor(i / cols)), i);
  pickFrame(sheet, part(b, cols, rows, d.index % cols, Math.floor(d.index / cols)));
}

export function laneHit(d: Draw, b: Box, x: number, y: number): V3 | null {
  if (!inside(b, x, y)) return null;
  const cols = d.size[1] > 1 ? d.size[0] : 16;
  const rows = Math.ceil(d.lanes / cols);
  const i = Math.floor(((y - b.y) / b.h) * rows) * cols + Math.floor(((x - b.x) / b.w) * cols);
  if (i >= d.lanes) return null;
  return compose(d.group, [i % d.size[0], Math.floor(i / d.size[0]) % d.size[1], 0], d.size);
}
