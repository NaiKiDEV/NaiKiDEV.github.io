import { RUN_MS } from "../model/constants.ts";
import type { Hop, Wire } from "../model/log.ts";
import type { Rail } from "./lane.ts";
import { railY, stepOf, waitY, xAt, type Field } from "./lane-view.ts";
import { ERROR, GROUND, INK, MONO, MUTED } from "./palette.ts";
import type { Scene } from "./zoom-view.ts";

type Ctx = CanvasRenderingContext2D;

export const ID_STEP = 12;
export const FONT = `11px ${MONO}`;
const NARROW_BAND = 30;

const NAMES: Partial<Record<Hop["note"], string>> = { after: "cursor", ping: "ping", pong: "pong", refused: "refused", close: "close" };

export const farRail = (hop: Hop, wire: Wire | undefined): Rail => (wire?.outcome === "refused" ? "proxy" : hop.dir === "up" ? "server" : "client");

type Side = "left" | "right";

function labeller(ctx: Ctx, f: Field): (row: string, text: string, x: number, y: number, side: Side, color: string) => boolean {
  const taken = new Map<string, [number, number][]>();
  return (row, text, x, y, side, color) => {
    const w = ctx.measureText(text).width;
    const x0 = side === "right" ? x : x - w;
    if (x0 < f.x0 + 2 || x0 + w > f.x0 + f.width) return false;
    const others = taken.get(row) ?? [];
    if (others.some(([a, b]) => x0 < b + 6 && x0 + w > a - 6)) return false;
    taken.set(row, [...others, [x0, x0 + w]]);
    ctx.textAlign = "left";
    ctx.lineWidth = 3;
    ctx.strokeStyle = GROUND;
    ctx.lineJoin = "round";
    ctx.strokeText(text, x0, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x0, y);
    return true;
  };
}

const span = (ids: readonly number[]): string => {
  const first = ids[0];
  const last = ids[ids.length - 1];
  return ids.length === 1 ? `${first}` : ids.length === 2 ? `${first}, ${last}` : `${first} to ${last}`;
};

export function drawLabels(ctx: Ctx, f: Field, { trace, lane, request }: Scene): void {
  ctx.font = FONT;
  ctx.textBaseline = "alphabetic";
  const put = labeller(ctx, f);
  for (const fall of lane.falls) {
    if (fall.to !== "client" || fall.got < f.from || fall.got > f.to) continue;
    const x = xAt(f, fall.got);
    if (!put("land", span(fall.ids), x + 6, f.client + 14, "right", INK)) put("land", span(fall.ids), x - 6, f.client + 14, "left", INK);
  }
  const step = stepOf(f, lane, "server", ID_STEP);
  if (step >= 11) {
    for (const w of lane.waits) {
      if (w.rail !== "server" || w.from < f.from || w.from > f.to) continue;
      put(`level ${w.level}`, String(w.id), xAt(f, w.from) - 6, waitY(f, step, w) + 4, "left", w.missed ? ERROR : MUTED);
    }
  }
  for (const hop of trace.hops) {
    if (hop.sent < f.from || hop.sent > f.to || hop.note === "retry" || hop.note === "change") continue;
    const wire = hop.wire === null ? undefined : trace.wires[hop.wire];
    const end = hop.got ?? hop.held ?? hop.sent;
    const text = hop.note === "ask" ? request : (NAMES[hop.note] ?? String(hop.status ?? ""));
    const width = wire?.kind === "request" ? xAt(f, wire.end ?? RUN_MS) - xAt(f, wire.start) : 0;
    const next = hop.wire === null ? undefined : trace.wires[hop.wire + 1];
    const room = width >= NARROW_BAND ? width : next ? xAt(f, next.start) - xAt(f, end) : f.width;
    if (room < ctx.measureText(text).width + 14) continue;
    const color = hop.got === null && hop.held === null ? ERROR : f.color;
    if (hop.dir === "up") put("up", text, xAt(f, end) + 7, railY(f, farRail(hop, wire)) + 15, "right", color);
    else if (width >= NARROW_BAND) put("down", text, xAt(f, hop.sent) - 6, f.client - 7, "left", color);
    else put("down", text, xAt(f, end) + 7, f.client - 7, "right", color);
  }
}
