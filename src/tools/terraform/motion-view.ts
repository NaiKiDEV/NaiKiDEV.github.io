import type { Cell, Mark, Row } from "./compare.ts";
import { clamp, inOut, mix, out } from "./ease.ts";
import { marksPitch, plate, type Layout, type Rect } from "./geometry.ts";
import type { GraphNode } from "./graph.ts";
import { pointOn, type Spot } from "./graph-view.ts";
import { rgba } from "./palette.ts";
import { drawMarks, marksX, marksY, type Brush } from "./plates.ts";
import type { Scene } from "./scene.ts";
import type { Film } from "./timeline.ts";

function runsOf(marks: readonly Mark[]): [number, number][] {
  const found: [number, number][] = [];
  marks.forEach((m, i) => {
    if (m.level === "none") return;
    const last = found.at(-1);
    if (last && i - last[1] <= 2) last[1] = i;
    else found.push([i, i]);
  });
  return found;
}

export function drawRings(b: Brush, l: Layout, was: Cell, cell: Cell, r: Rect, q: number): void {
  const { ctx, colors: c } = b;
  const step = marksPitch(l, r.w, cell.marks.length);
  cell.marks.forEach((m, i) => {
    if (m.tone !== "drift" || was.marks[i]?.tone === "drift") return;
    ctx.strokeStyle = rgba(c.drift, 1 - q);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(marksX(l, r) + i * step, marksY(l, r), 5 + 17 * out(q), 0, Math.PI * 2);
    ctx.stroke();
  });
}

export function drawPulses(b: Brush, l: Layout, film: Film, spots: ReadonlyMap<string, Spot>, nodes: ReadonlyMap<string, GraphNode>, t: number): void {
  const { ctx, colors: c } = b;
  for (const pulse of film.pulses) {
    if (t < pulse.start || t > pulse.end) continue;
    const from = spots.get(pulse.from);
    const to = spots.get(pulse.to);
    if (!from || !to) continue;
    const at = pointOn(from, to, l.step, nodes.get(pulse.to)?.lane ?? 0, inOut(clamp((t - pulse.start) / (pulse.end - pulse.start))));
    ctx.fillStyle = c.unknown;
    ctx.beginPath();
    ctx.arc(at.x, at.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawParcels(b: Brush, l: Layout, s: Scene, film: Film, t: number, sideways: (row: Row) => number): void {
  const { ctx, colors: c } = b;
  for (const parcel of film.parcels) {
    if (t < parcel.start || t > parcel.end) continue;
    const i = s.rows.findIndex((r) => r.key === parcel.row);
    const row = s.rows[i];
    if (!row) continue;
    const y = l.rowY[i] ?? 0;
    const p = inOut(clamp((t - parcel.start) / (parcel.end - parcel.start)));
    const beside = sideways(row);
    const a = plate(l, parcel.from, y, parcel.from === "side" ? 1 : 0);
    const z = plate(l, parcel.to, y, parcel.to === "side" ? 1 : parcel.to === "real" ? beside : 0);
    const x0 = marksX(l, a);
    const x1 = marksX(l, z);
    const x = mix(x0, x1, p);
    const my = marksY(l, a);
    if (parcel.sign === "-") {
      const sx = mix(a.x + a.w - 10, z.x - 9, p);
      const sy = l.narrow ? my : y + l.rowH / 2;
      ctx.fillStyle = c.bg;
      ctx.fillRect(sx - 7, sy - 7, 14, 14);
      ctx.strokeStyle = c.destroy;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(sx - 6.5, sy - 6.5, 13, 13);
      ctx.fillStyle = c.destroy;
      ctx.fillRect(sx - 3.5, sy - 0.8, 7, 1.6);
      continue;
    }
    const step = marksPitch(l, a.w, parcel.marks.length);
    for (const [first, last] of runsOf(parcel.marks)) {
      const left = Math.round(x + first * step - 5.5);
      const wide = Math.round((last - first) * step + 11);
      const tall = l.narrow ? 13 : 17;
      ctx.fillStyle = c.bg;
      ctx.fillRect(left, my - tall / 2, wide, tall);
      ctx.strokeStyle = rgba(c.text, 0.75);
      ctx.lineWidth = 1;
      ctx.strokeRect(left + 0.5, Math.round(my - tall / 2) + 0.5, wide - 1, tall - 1);
    }
    drawMarks(b, l, parcel.marks, x, my, a.w, 1, true);
  }
}
