import { vec } from "../../shaders/text.ts";
import { css } from "../../shaders/palette.ts";
import { corners } from "../../shaders/pipeline/loupe.ts";
import type { PipelineRead } from "../../shaders/pipeline/stages.ts";
import type { Box, Sheet } from "../../shaders/sheet.ts";
import type { WaveRead } from "../../shaders/waves.ts";
import { components } from "../../shaders/wgsl-shape.ts";
import type { Layout } from "./page.ts";
import { drawBuffers, drawFilter, place, type Binding, type SplitBoxes } from "./resources.ts";

export interface MainState {
  readonly layout: Layout;
  readonly stage: number;
  readonly t: number;
  readonly frame: Box;
  readonly source: Box;
  readonly split: number;
  readonly zoom: number;
  readonly bound: number;
  readonly fill: number;
  readonly pick: readonly [number, number] | null;
  readonly read: PipelineRead | null;
  readonly sample: { readonly uv: readonly [number, number]; readonly texture: string } | null;
  readonly image: { readonly width: number; readonly height: number; readonly pixels: Uint8Array };
  readonly bindings: readonly Binding[];
  readonly texture: { readonly size: readonly [number, number]; readonly name: string } | null;
  readonly tile: readonly [number, number] | null;
  readonly across: number;
  readonly boxes: SplitBoxes;
  readonly waves: WaveRead | null;
}

function placeIn(s: MainState): (x: number, y: number) => [number, number] {
  return (x, y) => [s.frame.x + ((x - s.source.x) / s.source.w) * s.frame.w, s.frame.y + ((y - s.source.y) / s.source.h) * s.frame.h];
}

function marker(sheet: Sheet, s: MainState): void {
  if (!s.pick || s.stage < 2) return;
  const [x, y] = placeIn(s)(s.pick[0] + 0.5, s.pick[1] + 0.5);
  const size = Math.max(9, s.frame.w / s.source.w + 4);
  sheet.frame({ x: x - size / 2, y: y - size / 2, w: size, h: size }, { tone: "bg", width: 3.5, alpha: 0.8 });
  sheet.frame({ x: x - size / 2, y: y - size / 2, w: size, h: size }, { tone: "cyan", width: 1.5 });
}

function paintCorners(sheet: Sheet, s: MainState): void {
  const r = s.read;
  if (!r?.trail || !s.pick || s.zoom < 0.98) return;
  const at = placeIn(s);
  const tri = corners(r).map(([x, y]) => at(x, y));
  if (tri.length < 3) return;
  const mid = at(s.pick[0] + 0.5, s.pick[1] + 0.5);
  const uv = r.outputs.findIndex((o) => o.name === "uv");
  const shown = uv >= 0 ? uv : r.outputs.findIndex((o) => o.location !== null);
  if (shown < 0) return;
  const out = r.outputs[shown]!;
  const n = Math.min(3, components(out.type)?.count ?? 1);
  const cx = (tri[0]![0] + tri[1]![0] + tri[2]![0]) / 3;
  const cy = (tri[0]![1] + tri[1]![1] + tri[2]![1]) / 3;
  tri.forEach(([x, y], k) => {
    sheet.line([[x, y], mid], { tone: "cyan", alpha: 0.7, dash: [3, 3] });
    sheet.dot(x, y, 4.5, "cyan");
    const right = x >= cx;
    const tx = x + (right ? 12 : -12);
    const ty = y + (y >= cy ? 16 : -8);
    const align = right ? "left" : "right";
    const value = `${out.name} ${vec(r.corners[k]?.[shown] ?? [], n)}`;
    const w = sheet.measure(value, 12, true) + 12;
    sheet.block({ x: right ? tx - 6 : tx + 6 - w, y: ty - 20, w, h: 34 }, "bg", 0.86);
    sheet.text(`vertex ${r.trail!.triangle * 3 + k}`, tx, ty - 7, { align, size: 12 });
    sheet.text(value, tx, ty + 8, { align, mono: true, size: 12 });
  });
  const value = r.varyings[(r.raster?.varyings ?? []).findIndex((v) => v.name === out.name)];
  sheet.dot(mid[0], mid[1], 3.5, "bg");
  sheet.dot(mid[0], mid[1], 2.2, "cyan");
  if (value) {
    const px = s.frame.w / s.source.w;
    sheet.text(`${out.name} ${vec(value, n)}`, mid[0], mid[1] + px * 0.5 + 18, { align: "center", back: true, mono: true, tone: "cyan", size: 12 });
  }
}

function paintSplit(sheet: Sheet, s: MainState): void {
  if (s.split < 0.98 || !s.texture) return;
  const b = s.boxes.texture;
  const [tw, th] = s.texture.size;
  const bind = s.bindings.find((x) => x.name === s.texture!.name);
  const buffers = s.layout !== "texture";
  sheet.text(buffers && bind ? `${place(bind, sheet.width)}  ${s.texture.name}` : sheet.width < 480 ? s.texture.name : `${s.texture.name}, ${tw} x ${th}`, b.x, b.y - 7);
  sheet.frame(b, { tone: "line-strong" });
  const target = s.read?.probe;
  sheet.text(target && sheet.width > 480 ? `Render target, ${target.width} x ${target.height}` : "Render target", s.frame.x, s.frame.y - 7);
  sheet.frame(s.frame, { tone: "line-strong" });
  if (buffers) {
    const tri = s.read ? corners(s.read).map(([x, y]) => placeIn(s)(x, y)) : [];
    drawBuffers(sheet, sheet.width, sheet.height, { bindings: s.bindings, triangle: s.read?.trail?.triangle ?? -1, vertices: s.read?.probe.mesh?.count ?? 0, corners: tri, bound: s.bound });
  }
  if (!s.sample || !s.pick || s.bound < 4) return;
  const u = s.sample.uv[0] - Math.floor(s.sample.uv[0]);
  const v = s.sample.uv[1] - Math.floor(s.sample.uv[1]);
  const x = b.x + u * b.w;
  const y = b.y + v * b.h;
  const p = placeIn(s)(s.pick[0] + 0.5, s.pick[1] + 0.5);
  sheet.line([[x, y], p], { tone: "bg", width: 4, alpha: 0.7 });
  sheet.line([[x, y], p], { tone: "cyan", width: 1.25 });
  if (s.tile) {
    const tx = Math.floor((u * tw) / s.tile[0]);
    const ty = Math.floor((v * th) / s.tile[1]);
    const w = (s.tile[0] / tw) * b.w;
    const h = (s.tile[1] / th) * b.h;
    const g = { x: b.x + tx * w, y: b.y + ty * h, w, h };
    sheet.frame(g, { tone: "bg", width: 4 });
    sheet.frame(g, { tone: "cyan", width: 2 });
    sheet.text(`workgroup ${tx}, ${ty}`, b.x + b.w, b.y - 7, { align: "right", tone: "cyan" });
    return;
  }
  const sampler = b.w < 180 ? undefined : s.bindings.find((q) => q.kind === "sampler");
  const size = Math.min(84, b.w * 0.36);
  const gx = u > 0.5 ? b.x + 8 : b.x + b.w - size - 8;
  const gy = v > 0.5 ? b.y + 8 : b.y + b.h - size - 8;
  const lens = { x: gx, y: gy, w: size, h: size };
  const back = { x: gx - 5, y: gy - 5, w: size + 10, h: size + 10 + (sampler ? 34 : 0) };
  const shift = back.y + back.h > b.y + b.h - 2 ? back.y + back.h - (b.y + b.h - 2) : 0;
  sheet.block({ ...back, y: back.y - shift }, "bg", 0.9);
  sheet.frame({ ...back, y: back.y - shift }, { tone: "line-strong" });
  const lensAt = { ...lens, y: lens.y - shift };
  drawFilter(sheet, lensAt, s.sample.uv, [s.image.width, s.image.height], (tx, ty) => {
    const i = (ty * s.image.width + tx) * 4;
    return css([s.image.pixels[i]! / 255, s.image.pixels[i + 1]! / 255, s.image.pixels[i + 2]! / 255]);
  });
  if (sampler) {
    sheet.text(sampler.name, lensAt.x, lensAt.y + size + 16, { tone: "text" });
    sheet.text(`binding ${sampler.binding}`, lensAt.x, lensAt.y + size + 30, { tone: "muted" });
  }
  sheet.ring(x, y, 5, { tone: "bg", width: 4 });
  sheet.ring(x, y, 5, { tone: "cyan", width: 2 });
}

function paintLegend(sheet: Sheet, s: MainState): void {
  const y = sheet.height - 6;
  const items: [string, "text" | "coral" | "sand" | "blue" | "cyan" | "violet", "dot" | "disc" | "dash" | "hatch" | "block"][] = [];
  if (s.layout === "waves" && s.waves?.groups) items.push(["if side", "blue", "block"], ["else side", "sand", "block"], ["group runs both", "coral", "hatch"]);
  else if (s.layout === "order") items.push(["vertex invocation", "text", "dot"], ["fragment invocation", "sand", "block"]);
  else if (s.layout === "frame" && s.stage === 2) items.push(["front-facing", "text", "dash"], ["back-facing", "violet", "dash"], ["culled", "coral", "hatch"]);
  else if (s.layout === "frame" && s.stage === 5) items.push(["near", "text", "block"], ["a fragment failed here", "coral", "hatch"]);
  else if (s.layout === "frame" && s.stage === 6) items.push(["1 fragment", "text", "dot"], ["4 fragments", "text", "disc"]);
  let x = 0;
  for (const [text, tone, kind] of items) {
    if (kind === "dot") sheet.dot(x + 5, y - 4, 1.8, tone);
    else if (kind === "disc") sheet.dot(x + 5, y - 4, 4, tone);
    else if (kind === "dash") sheet.line([[x, y - 4], [x + 11, y - 4]], { tone, width: 1.5 });
    else if (kind === "block") sheet.block({ x, y: y - 9, w: 10, h: 10 }, tone, 0.8);
    else {
      sheet.hatch({ x, y: y - 9, w: 11, h: 10 }, tone, 1, 3.5);
      sheet.frame({ x, y: y - 9, w: 11, h: 10 }, { tone });
    }
    sheet.text(text, x + 16, y, { tone: "muted" });
    x += 16 + sheet.measure(text) + 18;
  }
}

export function paintMain(sheet: Sheet, s: MainState): void {
  sheet.clear();
  if (s.layout === "corners") paintCorners(sheet, s);
  else marker(sheet, s);
  paintSplit(sheet, s);
  paintLegend(sheet, s);
}
