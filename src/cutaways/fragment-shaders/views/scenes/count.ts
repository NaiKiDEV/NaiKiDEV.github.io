import { easeOut, linear, span } from "../../../shaders/motion.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { closest, countCovered, covers, fragmentsAt, nearestSlot, type Point } from "../../patch.ts";
import { cornersOf, drawEdges, drawMap, drawView, eachCell, foot, inset, legend, markPick, paintMap, spot, tile, title, zoomIn, type Draw, type Scene } from "../kit.ts";

const PIPS: readonly (readonly (readonly [number, number])[])[] = [
  [],
  [[0, 0]],
  [[-1, 1], [1, -1]],
  [[-1, 1], [1, 1], [0, -1]],
  [[-1, -1], [1, -1], [-1, 1], [1, 1]],
];

function pips(sheet: Sheet, b: Box, n: number, alpha: number): void {
  const reach = b.w * 0.18;
  const r = Math.max(1.4, b.w * 0.08);
  for (const [dx, dy] of PIPS[Math.min(n, 4)]!) {
    const x = b.x + b.w / 2 + dx * reach;
    const y = b.y + b.h / 2 + dy * reach;
    sheet.dot(x, y, r + 1.1, "bg", alpha);
    sheet.dot(x, y, r, "text", alpha);
  }
}

function density(sheet: Sheet, box: Box, d: Draw): void {
  if (!d.read?.shown || !d.live) return;
  const t = cornersOf(d, d.read.shown.triangle);
  const xs = t.map((c) => c[0]);
  const ys = t.map((c) => c[1]);
  const x0 = Math.floor(Math.min(...xs)) - 1;
  const y0 = Math.floor(Math.min(...ys)) - 1;
  const w = Math.max(...xs) + 1 - x0;
  const h = Math.max(...ys) + 1 - y0;
  const each = Math.min((box.w - 16) / 2, box.h - 40);
  title(sheet, box.x, "Picked triangle", "", box.y - 9);
  [1, 2].forEach((n, k) => {
    const b = { x: box.x + k * (each + 16), y: box.y, w: each, h: each };
    const scale = Math.min(each / w, each / h);
    const at = (x: number, y: number): [number, number] => [b.x + (each - w * scale) / 2 + (x - x0) * scale, b.y + (each - h * scale) / 2 + (y - y0) * scale];
    const r = Math.max(0.8, Math.min(3.2, (scale / n) * 0.26));
    sheet.clip(b, () => {
      for (let y = 0.5; y < h * n; y++) {
        for (let x = 0.5; x < w * n; x++) {
          const tx = x0 + x / n;
          const ty = y0 + y / n;
          const on = covers(t, tx, ty);
          const [px, py] = at(tx, ty);
          if (on) sheet.dot(px, py, r, "cyan");
          else if (n === 1) sheet.dot(px, py, 0.8, "text", 0.3);
        }
      }
      sheet.line(t.map((c) => at(c[0], c[1])), { tone: "cyan", width: 1.2 }, true);
    });
    sheet.frame(b, { tone: "line-strong" });
    sheet.text(`${d.plan.target[0] * n} x ${d.plan.target[1] * n}`, b.x, b.y + each + 15, { tone: "muted", mono: true });
    sheet.text(`${countCovered(t, n)} fragments`, b.x, b.y + each + 30, { tone: "cyan" });
  });
}

export function countScene(): Scene {
  return {
    detail: "Triangle",
    plan: { across: 200, side: "wide" },
    rows: 15,
    enter(m) {
      zoomIn(m);
      m.go("test", 1, 1300, { from: 0, delay: 850, ease: linear });
      m.go("shade", 1, 600, { from: 0, delay: 2300 });
      m.go("pips", 1, 400, { from: 0, delay: 2800, ease: easeOut });
    },
    seek(read, d) {
      if (!read.region) return null;
      const { x, y, w } = read.region.region;
      const many = read.region.cells.flatMap((c, i): Point[] => (fragmentsAt(c, d.scene.cull) > 1 ? [[x + (i % w), y + Math.floor(i / w)]] : []));
      return closest(many, read.probe.pick!);
    },
    frame(pass, d) {
      const zoom = d.motion.get("zoom", 1);
      drawView(pass, d, Math.max(1 - span(zoom, 0.6, 1), d.motion.get("shade", 1)));
      drawEdges(pass, d, { alpha: 0.6 });
      drawMap(pass, d);
    },
    paint(sheet, d) {
      title(sheet, 0, "Render target", `pixels ${Math.ceil(d.view.scale)} times larger`);
      const read = d.read;
      const zoom = span(d.motion.get("zoom", 1), 0.6, 1);
      if (read?.region && d.live && zoom > 0) {
        const { cull, depth } = d.scene;
        const shade = d.motion.get("shade", 1);
        const upTo = d.motion.get("test", 1) * read.region.cells.length;
        const dots = d.motion.get("pips", 1);
        sheet.clip(d.plan.picture, () => {
          eachCell(d, (x, y, i) => {
            const cell = read.region!.cells[i]!;
            const slot = nearestSlot(cell, cull, depth);
            const b = tile(d, x, y);
            const tested = i < upTo;
            if (tested && slot && shade < 1) {
              const mine = slot.triangle === read.shown?.triangle;
              sheet.block(inset(b, 0.5), mine ? "cyan" : "text", (mine ? 0.5 : 0.2 + (slot.triangle % 5) * 0.03) * (1 - shade));
            }
            if (tested && slot) pips(sheet, b, dots > 0 ? fragmentsAt(cell, cull) : 1, 0.9 * zoom);
            else {
              const [cx, cy] = spot(d, x + 0.5, y + 0.5);
              sheet.dot(cx, cy, 1.3, "text", (tested ? 0.16 : 0.45) * zoom);
            }
          });
        });
      }
      markPick(sheet, d);
      sheet.frame(d.plan.picture, { tone: "line-strong" });
      legend(sheet, 0, foot(d), [{ mark: "dot", tone: "muted", text: "one fragment" }, { mark: "line", tone: "cyan", text: "picked triangle" }]);
      const rest = paintMap(sheet, d);
      if (rest) density(sheet, rest, d);
    },
    aside: (sheet, box, d) => density(sheet, { ...box, y: box.y + 18, h: box.h - 18 }, d),
    label(d) {
      const cell = d.read?.pipeline.steps.length ?? 0;
      return `Pixels of the render target enlarged, with the triangles over them. ${cell} fragments at the picked pixel`;
    },
  };
}
