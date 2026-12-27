import { easeOut, linear, span } from "../../../shaders/motion.ts";
import { css } from "../../../shaders/palette.ts";
import { visibleSide } from "../../../shaders/pipeline/pixel.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { cornersOf, drawEdges, drawMap, drawView, eachCell, foot, inset, legend, markPick, paintMap, spot, tile, title, zoomIn, type Draw, type Scene } from "../kit.ts";
import { closest, nearestSlot, type Point } from "../../patch.ts";
import { SAMPLE_AT, type Samples } from "../samples.ts";

function colorOf(s: Samples, i: number, k: number): Float32Array {
  return s.samples.subarray((i * s.count + k) * 4, (i * s.count + k) * 4 + 4);
}

function resolved(s: Samples, i: number): string {
  return `rgb(${s.resolved[i * 4]} ${s.resolved[i * 4 + 1]} ${s.resolved[i * 4 + 2]})`;
}

function sampleDot(sheet: Sheet, x: number, y: number, r: number, color: string | null, strong: boolean): void {
  sheet.dot(x, y, r + (strong ? 2.2 : 1.4), strong ? "cyan" : "text", strong ? 1 : 0.85);
  sheet.dot(x, y, r + 0.5, "bg");
  if (!color) return;
  sheet.ctx.fillStyle = color;
  sheet.ctx.beginPath();
  sheet.ctx.arc(x, y, r, 0, Math.PI * 2);
  sheet.ctx.fill();
}

function regionEdges(sheet: Sheet, d: Draw): void {
  const seen = new Set<number>();
  for (const c of d.read!.region!.cells) for (const s of c.slots) if (visibleSide(d.scene.cull, s.front)) seen.add(s.triangle);
  const mine = d.read!.shown?.triangle ?? -1;
  const outline = (t: number): [number, number][] => cornersOf(d, t).map((c) => spot(d, c[0], c[1]));
  for (const t of seen) if (t !== mine) sheet.line(outline(t), { tone: "text", alpha: 0.55 }, true);
  if (mine >= 0) sheet.line(outline(mine), { tone: "cyan", width: 1.6 }, true);
}

export function samplesScene(): Scene {
  const indexOf = (d: Draw): number => {
    const r = d.read!.region!.region;
    return (d.pick![1] - r.y) * r.w + (d.pick![0] - r.x);
  };

  const detail = (sheet: Sheet, box: Box, d: Draw): void => {
    const s = d.read?.samples;
    if (!s || !d.read!.region || !d.pick || !d.live) return;
    const i = indexOf(d);
    if (i < 0 || i >= d.read!.region.cells.length) return;
    const size = Math.min(box.w - 60, box.h - 46);
    const b = { x: box.x, y: box.y, w: size, h: size };
    const test = d.motion.get("test", 1);
    const mix = d.motion.get("resolve", 1);
    title(sheet, box.x, "Picked pixel", "", box.y - 9);
    if (mix > 0) {
      sheet.ctx.globalAlpha = mix;
      sheet.paint(resolved(s, i), b);
      sheet.ctx.globalAlpha = 1;
    }
    sheet.clip(b, () => {
      const seen = new Set((d.read!.region!.cells[i]!.slots ?? []).map((x) => x.triangle));
      for (const t of seen) sheet.line(cornersOf(d, t).map((c) => [b.x + (c[0] - d.pick![0]) * size, b.y + (c[1] - d.pick![1]) * size] as [number, number]), { tone: "text", alpha: 0.6 }, true);
    });
    sheet.frame(b, { tone: "cyan", width: 2 });
    sheet.cross(b.x + size / 2, b.y + size / 2, 5, { tone: "text", width: 1.5 });
    SAMPLE_AT.forEach(([x, y], k) => sampleDot(sheet, b.x + x * size, b.y + y * size, 8, test >= 1 ? css(colorOf(s, i, k)) : null, d.focus.has("px:samples")));
    const y = b.y + size + 14;
    SAMPLE_AT.forEach((_, k) => {
      const at = { x: box.x + k * 24, y, w: 18, h: 18 };
      sheet.paint(css(colorOf(s, i, k)), at);
      sheet.frame(at, { tone: "line-strong" });
    });
    const to = { x: box.x + size - 34, y, w: 34, h: 18 };
    if (to.x > box.x + 104) {
      sheet.line([[box.x + 96, y + 9], [to.x - 6, y + 9]], { tone: "muted" });
      sheet.head(to.x - 4, y + 9, 0, 6, "muted");
    }
    sheet.paint(resolved(s, i), to);
    sheet.frame(to, { tone: "cyan", width: 1.5 });
  };

  return {
    detail: "Samples",
    plan: { across: 200, side: "wide" },
    rows: 8,
    samples: true,
    enter(m) {
      zoomIn(m);
      m.go("test", 1, 1400, { from: 0, delay: 1000, ease: linear });
      m.go("resolve", 1, 900, { from: 0, delay: 2700, ease: easeOut });
    },
    seek(read, d) {
      const s = read.samples;
      if (!s || !read.region) return null;
      const { x, y, w } = read.region.region;
      const cut = read.region.cells.flatMap((c, i): Point[] => {
        if (!nearestSlot(c, d.scene.cull, d.scene.depth)) return [];
        const empty = SAMPLE_AT.filter((_, k) => colorOf(s, i, k).every((v, n) => n > 2 || Math.abs(v - d.scene.clear[n]!) < 0.01)).length;
        return empty === 1 || empty === 2 ? [[x + (i % w), y + Math.floor(i / w)]] : [];
      });
      return closest(cut, read.probe.pick!);
    },
    frame(pass, d) {
      drawView(pass, d, 1 - span(d.motion.get("zoom", 1), 0.6, 1));
      drawMap(pass, d);
      if (d.motion.get("zoom", 1) < 1 || !d.live) drawEdges(pass, d, { alpha: 0.6 });
    },
    paint(sheet, d) {
      const s = d.read?.samples;
      const zoom = span(d.motion.get("zoom", 1), 0.6, 1);
      if (s && d.live && zoom > 0) {
        const total = s.resolved.length / 4;
        const upTo = d.motion.get("test", 1) * total;
        const mix = d.motion.get("resolve", 1);
        const r = d.view.scale * 0.075;
        sheet.clip(d.plan.picture, () => {
          if (mix > 0) {
            sheet.ctx.globalAlpha = mix;
            eachCell(d, (x, y, i) => sheet.paint(resolved(s, i), inset(tile(d, x, y), 0.5)));
            sheet.ctx.globalAlpha = 1;
          }
          if (mix < 1) eachCell(d, (x, y) => sheet.frame(inset(tile(d, x, y), 0.5), { tone: "line-strong", alpha: zoom * (1 - mix) }));
          if (zoom >= 1) regionEdges(sheet, d);
          eachCell(d, (x, y, i) => {
            const b = tile(d, x, y);
            SAMPLE_AT.forEach(([sx, sy], k) => sampleDot(sheet, b.x + sx * b.w, b.y + sy * b.h, r, i < upTo ? css(colorOf(s, i, k)) : null, false));
          });
        });
      }
      title(sheet, 0, "Four samples per pixel", "colour stored in each");
      markPick(sheet, d);
      sheet.frame(d.plan.picture, { tone: "line-strong" });
      legend(sheet, 0, foot(d), [{ mark: "ring", tone: "text", text: "sample" }, { mark: "fill", tone: "sand", text: "resolved pixel" }]);
      const rest = paintMap(sheet, d);
      if (rest) detail(sheet, rest, d);
    },
    aside: (sheet, box, d) => detail(sheet, { ...box, y: box.y + 18, h: box.h - 18 }, d),
    label: () => "Pixels with their four sample points and the colour each stores, over the resolved colour",
  };
}
