import type { Gpu } from "../../../shaders/gpu.ts";
import { easeOut, linear, span } from "../../../shaders/motion.ts";
import type { Program } from "../../../shaders/program.ts";
import type { Scene as GpuScene } from "../../../shaders/scene.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { WaveTool, type WaveRead } from "../../../shaders/waves.ts";
import { closest, nearestSlot, quadCells, quadOf, type Point } from "../../patch.ts";
import { drawEdges, drawMap, drawView, eachCell, foot, inset, legend, markPick, paintMap, tile, title, zoomIn, type Draw, type Scene } from "../kit.ts";
import { drawQuad, readQuad } from "../quad.ts";
import type { RegionRead } from "../readback.ts";
import { pickedQuad, quadLines } from "./quads.ts";

const INSIDE = 1;

export function branchScene(gpu: Gpu, scene: GpuScene): Scene {
  const waves = new WaveTool(scene, gpu.subgroupOps);
  let ready: Program | null = null;
  let sides: WaveRead | null = null;

  const enters = (x: number, y: number): boolean => sides?.at(x, y).side === INSIDE;

  function mixed(r: RegionRead, d: Draw, x: number, y: number): boolean {
    const owner = new Map<number, number>();
    for (const [px, py] of quadCells(x, y)) {
      const cell = r.cells[(py - r.region.y) * r.region.w + (px - r.region.x)];
      const slot = cell ? nearestSlot(cell, d.scene.cull, d.scene.depth) : null;
      if (slot) owner.set(slot.triangle, (owner.get(slot.triangle) ?? 0) | (enters(px, py) ? 1 : 2));
    }
    return [...owner.values()].some((v) => v === 3);
  }

  function lowest(d: Draw): number {
    const r = d.read?.region;
    const at = r?.varyings.findIndex((v) => v.name === "uv") ?? -1;
    if (!r || at < 0) return 0;
    let least = Infinity;
    r.cells.forEach((c, i) => {
      const slot = nearestSlot(c, d.scene.cull, d.scene.depth);
      if (slot && enters(r.region.x + (i % r.region.w), r.region.y + Math.floor(i / r.region.w))) least = Math.min(least, slot.values[at]![1]!);
    });
    return least;
  }

  const detail = (sheet: Sheet, box: Box, d: Draw): void => {
    const q = readQuad(d, "uv", 1);
    if (!q || !d.live || !sides) return;
    const least = lowest(d);
    const reads = q.cells.map((c) => (c.covered ? enters(c.x, c.y) : c.value >= least));
    const each = { y: box.y + 18, w: Math.floor((box.w - 24) / 2), h: box.h - 18 };
    const t = d.motion.get("quad", 1);
    title(sheet, box.x, "Derivative of uv.y", "", box.y - 9);
    sheet.text("inside the branch", box.x, box.y + 8, { tone: "muted" });
    drawQuad(sheet, { x: box.x, ...each }, d, q, { t: span(t, 0, 0.5), fill: reads, missing: reads.map((r) => !r) });
    const x = box.x + each.w + 24;
    sheet.text("before it", x, box.y + 8, { tone: "muted" });
    drawQuad(sheet, { x, ...each }, d, q, { t: span(t, 0.5, 1), fill: reads });
  };

  return {
    detail: "Quad",
    plan: { across: 200, side: "wide" },
    rows: 15,
    async prepare(program) {
      ready = null;
      sides = null;
      if (await waves.prepare(program)) ready = program;
    },
    enter(m) {
      zoomIn(m);
      m.go("fill", 1, 700, { from: 0, delay: 900, ease: linear });
      m.go("help", 1, 800, { from: 0, delay: 1700, ease: linear });
      m.go("quad", 1, 2600, { from: 0, delay: 2500, ease: easeOut });
    },
    encode(f) {
      if (f.fresh && ready === f.program) waves.encode(f);
    },
    async collect(program) {
      sides = ready === program ? await waves.read() : null;
    },
    seek(read, d) {
      const r = read.region;
      if (!r || !sides || !read.shown) return undefined;
      const { x, y, w, h } = r.region;
      const whole: Point[] = [];
      const loose: Point[] = [];
      for (let cy = y; cy < y + h; cy++) {
        for (let cx = x; cx < x + w; cx++) {
          const cell = r.cells[(cy - y) * w + cx - x]!;
          const own = nearestSlot(cell, d.scene.cull, d.scene.depth);
          const [qx, qy] = quadOf(cx, cy, read.offset);
          const one = quadCells(qx, qy).every(([a, b]) => {
            const near = r.cells[(b - y) * w + a - x];
            return near && nearestSlot(near, d.scene.cull, d.scene.depth)?.triangle === own?.triangle;
          });
          if (own && enters(cx, cy) && mixed(r, d, qx, qy)) (one ? whole : loose).push([cx, cy]);
        }
      }
      return closest(whole.length ? whole : loose, read.probe.pick!);
    },
    frame(pass, d) {
      drawView(pass, d, 1 - 0.55 * span(d.motion.get("zoom", 1), 0.6, 1));
      drawEdges(pass, d, { alpha: 0.4 });
      drawMap(pass, d);
    },
    paint(sheet, d) {
      const zoom = span(d.motion.get("zoom", 1), 0.6, 1);
      let split = 0;
      if (d.read?.region && d.live && sides) {
        const count = d.read.region.cells.length;
        const fill = d.motion.get("fill", 1) * count;
        const help = d.motion.get("help", 1) * count;
        sheet.clip(d.plan.picture, () => {
          eachCell(d, (x, y, i) => {
            const b = inset(tile(d, x, y), 0.5);
            if (enters(x, y) && i < fill) sheet.block(b, "blue", 0.5);
            const [qx, qy] = quadOf(x, y, d.read!.offset);
            if (qx !== x || qy !== y || !mixed(d.read!.region!, d, x, y)) return;
            split++;
            if (i >= help) return;
            const q = tile(d, x, y, 2);
            sheet.hatch(inset(q, 1), "coral", 0.55, 6);
            sheet.frame(inset(q, 1), { tone: "coral", width: 1.5 });
          });
          quadLines(sheet, d, zoom * 0.7);
        });
      }
      title(sheet, 0, "Which side of the branch", split ? `${split} mixed quads in view` : "");
      pickedQuad(sheet, d);
      markPick(sheet, d);
      sheet.frame(d.plan.picture, { tone: "line-strong" });
      legend(sheet, 0, foot(d), [{ mark: "fill", tone: "blue", text: "enters the branch" }, { mark: "hatch", tone: "coral", text: "quad on both sides" }]);
      const rest = paintMap(sheet, d);
      if (rest) detail(sheet, rest, d);
    },
    aside: (sheet, box, d) => detail(sheet, { ...box, y: box.y + 20, h: box.h - 20 }, d),
    label: () => "Pixels coloured by the side of the branch they take, with the quads that hold both sides marked",
  };
}
