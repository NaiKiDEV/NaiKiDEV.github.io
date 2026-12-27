import type { DrawPart } from "../kit/types";
import { MAP_FIELDS, ORDER_FIELDS, SEATS, SEAT_FIELDS, plural, type World } from "./model";
import { cellsOf, hall, type Grid } from "./hall";
import { INK, Pen } from "../kit/pen";

interface State {
  readonly objects: string;
  readonly fields: number;
  readonly joined: number;
  readonly tone: "read" | "write";
  readonly built: string | null;
  readonly source: string;
  readonly target: string;
  readonly note: string;
}

const LINES = 10;
const TOP = 19;
const TICK = 4.4;

const placeOf = (i: number, dx: number, dy: number): { x: number; y: number } => ({ x: Math.floor(i / LINES) * dx, y: TOP + (i % LINES) * dy });

function draw(host: SVGGElement, w: number, h: number, s: State, before: State | undefined): void {
  const pen = Pen.on(host, !before);
  const most = s.fields + s.joined;
  const dx = most * TICK + 11;
  const dy = (h - TOP) / LINES;
  const left = dx * 4 - 11;
  const pitch = Math.min(17, (h - TOP) / 5);
  const grid: Grid = { x: w - 8 * pitch + 2, y: TOP, dx: pitch, dy: (h - TOP) / 5, gap: 2 };
  pen.title("source", 0, 10, s.source);
  pen.title("target", grid.x, 10, s.target);
  SEATS.forEach((_, i) => {
    const at = placeOf(i, dx, dy);
    const kind = s.objects[i]!;
    const count = kind === "." ? 0 : kind === "1" ? most : s.fields;
    const used = s.tone === "read" ? MAP_FIELDS : count;
    pen.put(`rest${i}`, "path", { d: `M${at.x} ${at.y + dy / 2}h${most * TICK - 1}`, style: `stroke:${INK.faint};stroke-dasharray:${kind === "." ? "1.5 2.5" : "none"}` });
    const need = tickPath(at, dy, 0, Math.min(used, count));
    const spare = tickPath(at, dy, used, count);
    pen.put(`need${i}`, "path", { d: need, style: `fill:${INK[s.tone]}` });
    pen.put(`spare${i}`, "path", { d: spare, style: `fill:${INK.fill}` });
  });
  const middle = left + (grid.x - left) / 2;
  const y = TOP + (h - TOP) / 2;
  const reach = (grid.x - left) / 2 - 8;
  pen.put("arrow", "path", { d: `M${middle - reach} ${y}h${reach * 2}m-5 -3.5l5 3.5l-5 3.5`, style: `fill:none;stroke:${s.built ? INK.read : INK.faint};stroke-width:1.2` });
  const fresh = Boolean(before && !before.built && s.built);
  hall(pen, "map", s.built ?? ".".repeat(SEATS.length), grid, before?.built ?? undefined, fresh ? (i) => placeOf(i, dx, dy) : undefined);
  s.note.split(", ").forEach((line, i) => pen.put(`note${i}`, "text", { x: middle, y: i === 0 ? y - 9 : y + 18, "text-anchor": "middle", "data-tone": "muted" }, line));
  pen.finish();
}

function tickPath(at: { x: number; y: number }, dy: number, from: number, to: number): string {
  let d = "";
  for (let i = from; i < to; i++) d += `M${(at.x + i * TICK).toFixed(1)} ${(at.y + 1).toFixed(1)}h3.4v${(dy - 2.4).toFixed(1)}h-3.4z`;
  return d;
}

export function reshape(w: World, h: number, id: string, source: string): DrawPart {
  const entities = w.variant === "one-model";
  const { loaded } = w;
  const wanted = loaded && (entities || loaded.tone === "read") ? loaded : null;
  const objects = SEATS.map((seat) => (!wanted?.seats.has(seat) ? "." : wanted.sold.has(seat) ? "1" : "0")).join("");
  const count = [...objects].filter((c) => c !== ".").length;
  const joined = entities ? ORDER_FIELDS : 0;
  const fields = count * SEAT_FIELDS + [...objects].filter((c) => c === "1").length * joined;
  const reading = wanted?.tone === "read";
  const state: State = {
    objects,
    fields: SEAT_FIELDS,
    joined,
    tone: wanted?.tone ?? "read",
    built: w.built ? cellsOf(w, w.built) : null,
    source: wanted ? plural(count, source) : `No ${source}s loaded`,
    target: "Seat map",
    note: wanted ? (reading ? `${fields} fields, ${count * MAP_FIELDS} used` : `${fields} fields, no map`) : "",
  };
  return { kind: "draw", id, h, state, draw: (host, width, height, before) => draw(host, width, height, state, before as State | undefined) };
}
