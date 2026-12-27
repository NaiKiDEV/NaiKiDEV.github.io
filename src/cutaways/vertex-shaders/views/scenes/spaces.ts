import { transform } from "../../../shaders/matrix.ts";
import { easeInOut, linear, span, type Motion } from "../../../shaders/motion.ts";
import { ink } from "../../../shaders/palette.ts";
import type { Space } from "../../../shaders/pictures.ts";
import { fit, type Box, type Sheet } from "../../../shaders/sheet.ts";
import { SPACES, eyeClip, placeIn, spaceIn, volume, type SpaceId } from "../../spaces.ts";
import { LINE, drawImage, drawMesh, markTriangle, markVertex, scissor, type Draw, type Scene } from "../kit.ts";
import { caption, coordText, spotIn, tag, volumeLines } from "../marks.ts";
import { clipOf, stored } from "../read.ts";
import { PRODUCT, paintProduct } from "./product.ts";

const STEP_MS = 1150;

interface Stop {
  readonly a: SpaceId;
  readonly b: SpaceId;
  readonly t: number;
  readonly from: Space;
  readonly to: Space;
}

export function screenBox(d: Draw, area: Box): Box {
  return fit(area, d.values.width / d.values.height);
}

function area(d: Draw, id: SpaceId): Box {
  const w = d.canvas.w - (d.phone ? 0 : PRODUCT);
  const { h } = d.canvas;
  if (id === "screen") return screenBox(d, { x: 0, y: 40, w: w - 8, h: h - 62 });
  return { x: 26, y: 26, w: w - 52, h: h - 44 };
}

function stop(d: Draw): Stop {
  const p = Math.min(SPACES.length - 1, Math.max(0, d.motion.get("space")));
  const i = Math.min(SPACES.length - 2, Math.floor(p));
  const a = SPACES[i]!.id;
  const b = SPACES[i + 1]!.id;
  const make = (id: SpaceId): Space => spaceIn(id, d.values, area(d, id), d.canvas, d.bounds);
  return { a, b, t: easeInOut(span(p - i, 0.14, 0.96)), from: make(a), to: make(b) };
}

export function travel(m: Motion, to: SpaceId, from?: SpaceId): void {
  const k = SPACES.findIndex((s) => s.id === to);
  const start = from ? SPACES.findIndex((s) => s.id === from) : m.get("space");
  m.go("space", k, Math.max(500, Math.abs(k - start) * STEP_MS), { from: start, ease: linear });
}

function axes(sheet: Sheet, spot: (v: readonly [number, number, number]) => readonly number[], alpha: number, size: number): void {
  if (alpha <= 0) return;
  const o = spot([0, 0, 0]);
  for (const [name, v] of [["x", [size, 0, 0]], ["y", [0, size, 0]], ["z", [0, 0, size]]] as const) {
    const p = spot(v as unknown as readonly [number, number, number]);
    sheet.line([[o[0]!, o[1]!], [p[0]!, p[1]!]], { tone: "sand", alpha: alpha * 0.9 });
    const l = Math.hypot(p[0]! - o[0]!, p[1]! - o[1]!) || 1;
    sheet.text(name, p[0]! + ((p[0]! - o[0]!) / l) * 9, p[1]! + ((p[1]! - o[1]!) / l) * 9, { mono: true, tone: "sand", align: "center", base: "middle", alpha, back: true });
  }
}

function guides(sheet: Sheet, d: Draw, id: SpaceId, space: Space, alpha: number): void {
  if (alpha <= 0.02) return;
  const spot = spotIn(space, d.canvas);
  const corners = volume(d.values).map(spot);
  const note = (text: string, p: readonly number[], dx: number, dy: number, align: CanvasTextAlign = "center"): void =>
    sheet.text(text, p[0]! + dx, p[1]! + dy, { mono: true, tone: "blue", align, alpha: alpha * 0.95, back: true });
  if (id === "object") axes(sheet, (v) => placeIn(space, d.canvas, v, []), alpha, 0.55);
  if (id === "world") {
    axes(sheet, (v) => spot(transform(d.values.viewProj, [...v, 1])), alpha, 0.55);
    note("camera", spot(eyeClip(d.values)), 0, 18);
    note("near", corners[3]!, 0, -8);
    note("far", corners[7]!, 0, -8);
  }
  if (id === "clip") {
    note("w = 0", spot([0, 0, 0, 0]), 0, 18);
    note(`w = ${d.values.near.toFixed(1)}`, corners[3]!, 0, -8);
    note(`w = ${d.values.far.toFixed(1)}`, corners[7]!, 0, -8);
  }
  if (id === "ndc") {
    note("-1, -1, 0", corners[0]!, 0, 16);
    note("1, 1, 0", corners[2]!, 0, -9);
    note("1, 1, 1", corners[6]!, 0, -9);
  }
  if (id === "screen") {
    const b = area(d, "screen");
    sheet.text("0, 0", b.x, b.y - 7, { mono: true, tone: "blue", alpha });
    sheet.text(`${d.values.width}, ${d.values.height}`, b.x + b.w, b.y + b.h + 15, { mono: true, tone: "blue", align: "right", alpha });
  }
}

export function spacesScene(from: SpaceId, to: SpaceId): Scene {
  return {
    enter(m) {
      travel(m, to, from);
    },
    frame(pass, d) {
      const s = stop(d);
      const image = s.b === "screen" ? span(s.t, 0.72, 1) : 0;
      scissor(pass, d, null);
      if (image > 0) drawImage(pass, d, area(d, "screen"), image);
      if (image < 1) drawMesh(pass, d, s.from, { to: s.to, t: s.t, ...(image > 0 ? { face: null, line: ink("text", LINE[3] * (1 - image)), cull: d.scene.cull } : {}) });
      markTriangle(pass, d, s.from, { to: s.to, t: s.t });
      markVertex(pass, d, s.from, { to: s.to, t: s.t });
    },
    paint(sheet, d) {
      const s = stop(d);
      const settled = s.t >= 0.5 ? s.b : s.a;
      const fade = Math.abs(s.t - 0.5) * 2;
      const k = SPACES.findIndex((x) => x.id === settled);
      const eye = (id: SpaceId): number => (id === "world" || id === "clip" ? 1 : 0);
      volumeLines(sheet, d.values, spotIn(s.a === "object" ? s.to : s.from, d.canvas, s.a === "object" ? null : s.to, s.t), s.a === "object" ? span(s.t, 0.4, 1) : 1, eye(s.a === "object" ? s.b : s.a) + (eye(s.b) - eye(s.a === "object" ? s.b : s.a)) * s.t);
      guides(sheet, d, settled, s.t >= 0.5 ? s.to : s.from, span(fade, 0.6, 1));
      caption(sheet, 0, 12, SPACES[k]!.name, k ? `after ${k === 1 ? "the model matrix" : k === 2 ? "view and projection" : k === 3 ? "the divide by w" : "the viewport transform"}` : "positions as stored in the vertex buffer", span(fade, 0.3, 1));
      if (!d.phone) paintProduct(sheet, d, settled, span(fade, 0.5, 1));
      if (!d.live || d.vertex < 0) return;
      const at = [placeIn(s.from, d.canvas, stored(d.read!, d.vertex, 0, 3), clipOf(d.read!, d.vertex)), placeIn(s.to, d.canvas, stored(d.read!, d.vertex, 0, 3), clipOf(d.read!, d.vertex))] as const;
      tag(sheet, at[0][0] + (at[1][0] - at[0][0]) * s.t, at[0][1] + (at[1][1] - at[0][1]) * s.t, coordText(settled, d.read!, d.vertex), { x: 0, y: 0, w: d.canvas.w - (d.phone ? 0 : PRODUCT), h: d.canvas.h }, span(fade, 0.5, 1));
    },
    panels(d) {
      const s = stop(d);
      const space = s.t >= 0.5 ? s.to : s.from;
      return [{ box: { x: 0, y: 0, w: d.canvas.w, h: d.canvas.h }, space }];
    },
  };
}
