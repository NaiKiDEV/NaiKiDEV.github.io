import { easeInOut } from "../../../shaders/motion.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import type { Draw, Scene } from "../kit.ts";
import { caption } from "../marks.ts";
import { screenOf, type VertexRead } from "../read.ts";

type Point = readonly [number, number];

function boxes(d: Draw): { left: Box; right: Box } {
  const { w, h } = d.canvas;
  const left = Math.min(w * 0.47, h - 40);
  return { left: { x: 0, y: 38, w: left, h: h - 42 }, right: { x: left + 24, y: 38, w: w - left - 24, h: h - 42 } };
}

function copies(read: VertexRead, vertex: number): number[] {
  const { first } = read.shared;
  const same = first[vertex % read.vertices];
  return Array.from(first.keys()).filter((i) => first[i] === same);
}

interface Grid {
  readonly cell: number;
  readonly across: number;
  readonly x: number;
  readonly y: number;
}

function gridIn(b: Box, count: number): Grid {
  const h = b.h - 40;
  const across = Math.ceil(Math.sqrt((count * b.w) / h));
  const cell = Math.min(b.w / across, h / Math.ceil(count / across));
  return { cell, across, x: b.x, y: b.y };
}

function middle(points: readonly Point[]): Point {
  return [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];
}

function fan(sheet: Sheet, d: Draw, b: Box, merged: number): void {
  const read = d.read!;
  const list = copies(read, d.vertex);
  const centre = screenOf(read, d.vertex);
  const corner = (i: number): Point => {
    const p = screenOf(read, i);
    return [p[0] - centre[0], p[1] - centre[1]];
  };
  const triangles = list.map((i) => {
    const t = Math.floor(i / 3) * 3;
    return { copy: i, points: [corner(t), corner(t + 1), corner(t + 2)] as const };
  });
  const reach = Math.max(1, ...triangles.flatMap((t) => t.points.map((p) => Math.max(Math.abs(p[0]), Math.abs(p[1])))));
  const s = (Math.min(b.w, b.h - 26) / 2 / reach) * 0.72;
  const o: Point = [b.x + b.w / 2, b.y + (b.h - 26) / 2];
  const put = (p: Point): Point => [o[0] + p[0] * s, o[1] + p[1] * s];
  sheet.clip({ x: b.x, y: b.y, w: b.w, h: b.h - 26 }, () => {
    for (let t = 0; t < read.vertices; t += 3) {
      const points = [corner(t), corner(t + 1), corner(t + 2)];
      if (points.every((p) => Math.abs(p[0] * s) > b.w || Math.abs(p[1] * s) > b.h)) continue;
      if ((points[1]![0] - points[0]![0]) * (points[2]![1] - points[0]![1]) - (points[1]![1] - points[0]![1]) * (points[2]![0] - points[0]![0]) >= 0) continue;
      sheet.line(points.map(put), { tone: "text", alpha: 0.16 }, true);
    }
  });
  const gap = Math.min(b.w, b.h) * 0.095 * (1 - merged);
  for (const t of triangles) {
    const m = middle(t.points);
    const l = Math.hypot(m[0], m[1]) || 1;
    const shift: Point = [(m[0] / l) * gap, (m[1] / l) * gap];
    const points = t.points.map((p): Point => {
      const q = put(p);
      return [q[0] + shift[0], q[1] + shift[1]];
    });
    sheet.fill(points, "text", 0.09);
    sheet.line(points, { tone: "text", alpha: 0.75 }, true);
    const at: Point = [o[0] + shift[0], o[1] + shift[1]];
    sheet.dot(at[0], at[1], 4, "cyan");
    if (merged < 0.6) {
      const away = 20 + gap * 0.5;
      sheet.text(String(t.copy), at[0] + (m[0] / l) * away, at[1] + (m[1] / l) * away, { mono: true, tone: "cyan", align: "center", base: "middle", back: true, alpha: 1 - merged / 0.6 });
    }
  }
  if (merged > 0.8) sheet.ring(o[0], o[1], 8, { tone: "cyan", alpha: (merged - 0.8) * 5 });
  const y = b.y + b.h - 6;
  if (merged < 0.5) sheet.text(`${list.length} copies of one vertex`, b.x + b.w / 2, y, { tone: "text", align: "center" });
  else sheet.text(`one stored vertex, ${list.length} indices`, b.x + b.w / 2, y, { tone: "text", align: "center" });
}

function field(sheet: Sheet, d: Draw, b: Box, merged: number): void {
  const read = d.read!;
  const { first, distinct } = read.shared;
  const g = gridIn(b, read.vertices);
  const same = first[d.vertex % read.vertices];
  const r = Math.max(0.9, g.cell * 0.3);
  const lit = d.focus.has("vx:copies");
  for (let i = 0; i < read.vertices; i++) {
    const x = g.x + (i % g.across) * g.cell + g.cell / 2;
    const y = g.y + Math.floor(i / g.across) * g.cell + g.cell / 2;
    const again = first[i] !== i;
    if (first[i] === same) {
      if (again && merged > 0.5) sheet.ring(x, y, r + 1, { tone: "cyan", width: 1.25 });
      else sheet.dot(x, y, r + 1, "cyan");
      continue;
    }
    if (!again) sheet.dot(x, y, r, "text", 0.85);
    else {
      if (merged < 1) sheet.dot(x, y, r, "text", 0.85 * (1 - merged));
      if (merged > 0) sheet.ring(x, y, Math.max(0.6, r - 0.35), { tone: lit ? "cyan" : "text", alpha: merged * (lit ? 0.7 : 0.34), width: 0.8 });
    }
  }
  const y = b.y + b.h - 6;
  const text = (n: number, name: string): string => `${n.toLocaleString("en-US")} ${name}`;
  if (merged < 0.5) sheet.text(text(read.vertices, "vertices"), b.x, y, { tone: "text" });
  else {
    sheet.dot(b.x + 4, y - 4, 2.6, "text", 0.85);
    sheet.text(text(distinct, "stored"), b.x + 12, y, { tone: "text" });
    const at = b.x + 24 + sheet.measure(text(distinct, "stored"));
    sheet.ring(at + 4, y - 4, 2.4, { tone: "text", alpha: 0.6, width: 1 });
    sheet.text(text(read.vertices - distinct, "repeats"), at + 12, y, { tone: "text" });
  }
}

export const indicesScene: Scene = {
  enter(m) {
    m.go("merge", 1, 1500, { from: 0, delay: 1300, ease: easeInOut });
  },
  paint(sheet, d) {
    if (!d.read || d.vertex < 0) return;
    const b = boxes(d);
    const merged = d.motion.get("merge", 1);
    caption(sheet, b.left.x, 12, d.phone ? "Picked vertex" : "Triangles around the picked vertex");
    caption(sheet, b.right.x, 12, d.phone ? "The draw" : "Vertices in the order the draw reads them");
    fan(sheet, d, b.left, merged);
    field(sheet, d, b.right, merged);
  },
  panels: () => [],
  hit(d, x, y) {
    if (!d.read) return -1;
    const b = boxes(d);
    const g = gridIn(b.right, d.read.vertices);
    const col = Math.floor((x - g.x) / g.cell);
    const row = Math.floor((y - g.y) / g.cell);
    const i = row * g.across + col;
    if (x >= g.x && col < g.across && row >= 0 && i < d.read.vertices) return i;
    return -1;
  },
  label(d) {
    return d.read ? `${d.read.shared.distinct} distinct vertices, ${d.read.vertices} in the list` : "";
  },
};
