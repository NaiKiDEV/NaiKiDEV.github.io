import type { PageContext, PageFrame } from "../page.ts";
import type { Box, Sheet } from "../sheet.ts";
import type { Surface } from "../surface.ts";
import { drawCore } from "./core.ts";
import { DRAW_STAGES, drawStage } from "./draw.ts";
import type { PipelineKit } from "./kit.ts";
import type { PipelineRead, StageId } from "./stages.ts";

const PIXEL = 14;

export interface LoupeView {
  readonly source: Box;
  paint(sheet: Sheet, box: Box, stage: StageId, read: PipelineRead | null): void;
}

const PICTURED: readonly StageId[] = ["vertex", "primitive", "raster", "fragment", "target"];

export function corners(read: PipelineRead): [number, number][] {
  const at = read.outputs.findIndex((o) => o.builtin === "position");
  return read.corners.map((c) => {
    const p = c[at] ?? new Float32Array(4);
    const w = p[3] || 1;
    return [((p[0]! / w + 1) / 2) * read.probe.width, ((1 - p[1]! / w) / 2) * read.probe.height];
  });
}

function records(sheet: Sheet, box: Box, read: PipelineRead): void {
  const tri = read.trail?.triangle ?? -1;
  const data = read.probe.vertexData;
  const first = Math.max(0, (tri < 0 ? 0 : tri * 3) - 1);
  const label = 38;
  const all: [string, number, number][] = [["position", 0, 3], ["normal", 3, 3], ["uv", 6, 2]];
  const groups = box.w < 160 ? all.slice(0, 1) : all;
  const cell = Math.floor((box.w - label - 8) / groups.reduce((n, g) => n + g[2], 0));
  const rows = 6;
  const h = Math.min(24, Math.floor((box.h - 26) / rows));
  const x0 = box.x + label;
  const y0 = box.y + 20;
  for (const [name, at, n] of groups) sheet.text(name, x0 + at * cell + (n * cell) / 2 + at, box.y + 11, { tone: "muted", align: "center" });
  for (let r = 0; r < rows; r++) {
    const v = first + r;
    if ((v + 1) * 8 > data.length) break;
    const on = tri >= 0 && Math.floor(v / 3) === tri;
    const y = y0 + r * h;
    sheet.text(String(v), x0 - 8, y + h / 2 + 4, { mono: true, align: "right", tone: on ? "cyan" : "muted" });
    for (const [, at, n] of groups) {
      for (let k = 0; k < n; k++) {
        const value = data[v * 8 + at + k]!;
        const cx = x0 + (at + k + 0.5) * cell + at;
        const radius = 1.2 + Math.min(1, Math.abs(value)) * (Math.min(h, cell) / 2 - 4);
        if (value < 0) sheet.ring(cx, y + h / 2, radius, { tone: on ? "cyan" : "text", alpha: on ? 1 : 0.45 });
        else sheet.dot(cx, y + h / 2, radius, on ? "cyan" : "text", on ? 1 : 0.4);
      }
      sheet.frame({ x: x0 + at * cell + at, y, w: n * cell, h }, { tone: on ? "cyan" : "line-strong", alpha: on ? 0.8 : 1 });
    }
  }
}

export function makeLoupe(ctx: PageContext, surface: () => Surface): LoupeView {
  const view = (): Box => {
    const box = surface().box("loupe");
    const p = ctx.pick() ?? [0, 0];
    const w = box.w / PIXEL;
    const h = box.h / PIXEL;
    return { x: p[0] + 0.5 - w / 2, y: p[1] + 0.5 - h / 2, w, h };
  };
  return {
    get source() {
      return view();
    },
    paint(sheet, box, stage, read) {
      if (!box.w || !read) return;
      if (stage === "input") {
        records(sheet, box, read);
        return;
      }
      if (stage === "depth" || stage === "blend") {
        drawCore(sheet, box, read.steps, read.probe.program.scene, { colors: stage === "blend" });
        return;
      }
      if (stage === "compute") return;
      const source = view();
      const at = (x: number, y: number): [number, number] => [box.x + (x - source.x) * PIXEL, box.y + (y - source.y) * PIXEL];
      const pick = read.probe.pick;
      sheet.clip(box, () => {
        const tri = corners(read).map(([x, y]) => at(x, y));
        if (stage === "raster" && pick) {
          for (let y = Math.floor(source.y); y < source.y + source.h; y++) {
            for (let x = Math.floor(source.x); x < source.x + source.w; x++) {
              const [cx, cy] = at(x + 0.5, y + 0.5);
              if (tri.length === 3 && within(tri as Triangle, cx, cy)) sheet.dot(cx, cy, 2, "bg");
            }
          }
        }
        if (tri.length === 3) {
          const mid: [number, number] = [(tri[0]![0] + tri[1]![0] + tri[2]![0]) / 3, (tri[0]![1] + tri[1]![1] + tri[2]![1]) / 3];
          if (stage === "primitive") winding(sheet, tri as Triangle, mid);
          tri.forEach(([x, y], k) => {
            const d = Math.hypot(x - mid[0], y - mid[1]) || 1;
            const name = String(read.trail!.triangle * 3 + k);
            const half = sheet.measure(name, 11, true) / 2 + 3;
            const lx = Math.min(box.x + box.w - half, Math.max(box.x + half, x + ((x - mid[0]) / d) * 13));
            const ly = Math.min(box.y + box.h - 9, Math.max(box.y + 9, y + ((y - mid[1]) / d) * 13));
            sheet.text(name, lx, ly + 4, { align: "center", mono: true, tone: "cyan", back: true });
          });
        }
        if (pick && stage !== "vertex" && stage !== "primitive") {
          const [x, y] = at(pick[0], pick[1]);
          sheet.frame({ x, y, w: PIXEL, h: PIXEL }, { tone: "cyan", width: 2 });
        }
      });
      sheet.frame(box, { tone: "line-strong" });
    },
  };
}

type Triangle = [[number, number], [number, number], [number, number]];

export function within(t: Triangle, x: number, y: number): boolean {
  const side = (a: [number, number], b: [number, number]): number => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  const s = [side(t[0], t[1]), side(t[1], t[2]), side(t[2], t[0])];
  return s.every((v) => v >= 0) || s.every((v) => v <= 0);
}

function winding(sheet: Sheet, t: Triangle, mid: [number, number]): void {
  const inner = t.map(([x, y]) => [mid[0] + (x - mid[0]) * 0.5, mid[1] + (y - mid[1]) * 0.5] as [number, number]);
  sheet.line([inner[0]!, inner[1]!, inner[2]!], { tone: "text", width: 1.5 });
  const [bx, by] = inner[1]!;
  const [cx, cy] = inner[2]!;
  sheet.head(cx, cy, Math.atan2(cy - by, cx - bx), 8, "text");
}

export function drawLoupe(pass: GPURenderPassEncoder, kit: PipelineKit, f: PageFrame, s: Surface, stage: StageId, loupe: LoupeView, triangle: number): void {
  const box = s.box("loupe");
  if (!box.w || !PICTURED.includes(stage)) return;
  drawStage(pass, kit, f, {
    box: s.pixels(box),
    source: loupe.source,
    stage: (DRAW_STAGES as readonly string[]).indexOf(stage),
    t: 1,
    dpr: s.dpr,
    mark: 2.4 * s.dpr,
    line: 1.1 * s.dpr,
    triangle,
    edges: 0.5,
  });
}

