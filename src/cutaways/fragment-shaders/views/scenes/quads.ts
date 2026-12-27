import { easeOut, linear, span } from "../../../shaders/motion.ts";
import { closest, coverage, quadCells, quadOf, type Point } from "../../patch.ts";
import { drawEdges, drawMap, drawView, eachCell, foot, inset, legend, markPick, paintMap, tile, title, zoomIn, type Draw, type Scene } from "../kit.ts";
import { drawQuad, readQuad } from "../quad.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";

export function quadLines(sheet: Sheet, d: Draw, alpha: number): void {
  if (alpha <= 0) return;
  const { picture: p } = d.plan;
  const { source, scale } = d.view;
  const [ox, oy] = d.read?.offset ?? [0, 0];
  const first = (v: number, o: number): number => Math.ceil((v - o) / 2) * 2 + o;
  for (let x = first(source.x, ox); x < source.x + source.w; x += 2) {
    const px = sheet.crisp(p.x + (x - source.x) * scale);
    sheet.line([[px, p.y], [px, p.y + p.h]], { tone: "text", alpha: 0.28 * alpha });
  }
  for (let y = first(source.y, oy); y < source.y + source.h; y += 2) {
    const py = sheet.crisp(p.y + (y - source.y) * scale);
    sheet.line([[p.x, py], [p.x + p.w, py]], { tone: "text", alpha: 0.28 * alpha });
  }
}

export function pickedQuad(sheet: Sheet, d: Draw): void {
  if (!d.pick) return;
  const [x, y] = quadOf(d.pick[0], d.pick[1], d.read?.offset);
  sheet.clip(d.plan.picture, () => sheet.frame(tile(d, x, y, 2), { tone: "text", width: d.focus.has("px:quad") ? 3 : 2 }));
}

export function quadsScene(): Scene {
  const input = "world";
  const detail = (sheet: Sheet, box: Box, d: Draw): void => {
    const q = readQuad(d, input);
    if (!q || !d.live) return;
    title(sheet, box.x, "Picked quad", q.name, box.y - 9);
    drawQuad(sheet, box, d, q, { t: d.motion.get("quad", 1) });
  };
  return {
    detail: "Quad",
    plan: { across: 200, side: "wide" },
    rows: 15,
    enter(m) {
      zoomIn(m);
      m.go("fill", 1, 700, { from: 0, delay: 900, ease: linear });
      m.go("help", 1, 700, { from: 0, delay: 1700, ease: linear });
      m.go("quad", 1, 1300, { from: 0, delay: 2500, ease: easeOut });
    },
    seek(read, d) {
      if (!read.region || !read.shown) return null;
      const { covered, helpers } = coverage(read.region, read.shown.triangle, d.scene.cull, read.offset);
      const { x, y, w } = read.region.region;
      const at = (i: number): Point => [x + (i % w), y + Math.floor(i / w)];
      const [px, py] = read.probe.pick!;
      return closest([...covered].map(at).filter(([cx, cy]) => {
        const [qx, qy] = quadOf(cx, cy, read.offset);
        const missing = quadCells(qx, qy).filter(([a, b]) => helpers.has((b - y) * w + (a - x))).length;
        return missing > 0 && missing < 3;
      }), [px, py]);
    },
    frame(pass, d) {
      drawView(pass, d, 1 - 0.55 * span(d.motion.get("zoom", 1), 0.6, 1));
      drawEdges(pass, d, { alpha: 0.4 });
      drawMap(pass, d);
    },
    paint(sheet, d) {
      const read = d.read;
      const zoom = span(d.motion.get("zoom", 1), 0.6, 1);
      let note = "";
      sheet.clip(d.plan.picture, () => quadLines(sheet, d, zoom));
      if (read?.region && read.shown && d.live) {
        const { covered, helpers } = coverage(read.region, read.shown.triangle, d.scene.cull, read.offset);
        const count = read.region.cells.length;
        const fill = d.motion.get("fill", 1) * count;
        const help = d.motion.get("help", 1) * count;
        const strong = d.focus.has("px:helpers");
        note = `triangle ${read.shown.triangle}: ${covered.size} fragments, ${helpers.size} helpers`;
        sheet.clip(d.plan.picture, () => {
          eachCell(d, (x, y, i) => {
            const b = inset(tile(d, x, y), 0.5);
            if (covered.has(i) && i < fill) sheet.block(b, "cyan", 0.45);
            if (helpers.has(i) && i < help) {
              sheet.hatch(b, "cyan", strong ? 1 : 0.75, 5);
              if (strong) sheet.frame(b, { tone: "cyan", width: 1.5 });
            }
          });
        });
      }
      title(sheet, 0, "2 x 2 quads", note);
      pickedQuad(sheet, d);
      markPick(sheet, d);
      sheet.frame(d.plan.picture, { tone: "line-strong" });
      legend(sheet, 0, foot(d), [{ mark: "fill", tone: "cyan", text: "fragment" }, { mark: "hatch", tone: "cyan", text: "helper" }, { mark: "frame", tone: "text", text: "picked quad" }]);
      const rest = paintMap(sheet, d);
      if (rest) detail(sheet, rest, d);
    },
    aside: (sheet, box, d) => detail(sheet, { ...box, y: box.y + 20, h: box.h - 20 }, d),
    label(d) {
      const q = readQuad(d, input);
      return q ? `Quads of the picked triangle. The picked quad has ${q.cells.filter((c) => !c.covered).length} helpers, dpdx of ${q.name} is ${q.dx.toFixed(4)}` : "Quads";
    },
  };
}
