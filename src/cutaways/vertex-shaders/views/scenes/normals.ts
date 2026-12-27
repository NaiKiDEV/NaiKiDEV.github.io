import { easeInOut } from "../../../shaders/motion.ts";
import { identity } from "../../../shaders/matrix.ts";
import { ink, type Tone } from "../../../shaders/palette.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { spaceIn } from "../../spaces.ts";
import { drawMesh, markVertex, scissor, tintOnce, whole, type Draw, type Panel, type Scene } from "../kit.ts";
import { caption } from "../marks.ts";
import type { VertexRead } from "../read.ts";
import { cutAt, placeRead, type Cut } from "../surface.ts";

const cuts = new WeakMap<VertexRead, { vertex: number; cut: Cut | null }>();

function cut(d: Draw): Cut | null {
  if (!d.read || d.vertex < 0) return null;
  let known = cuts.get(d.read);
  if (known?.vertex !== d.vertex) {
    known = { vertex: d.vertex, cut: cutAt(d.read, d.vertex, d.slot("normal")) };
    cuts.set(d.read, known);
  }
  return known.cut;
}

function boxes(d: Draw): { left: Box; right: Box } {
  const { w, h } = d.canvas;
  const side = d.phone ? w * 0.42 : Math.min(260, w * 0.36);
  return { left: { x: 0, y: 34, w: w - side - 20, h: h - 34 }, right: { x: w - side, y: 34, w: side, h: h - 34 } };
}

function panel(d: Draw): Panel {
  const { left } = boxes(d);
  const zoom = d.phone ? 1.5 : 1.42;
  const w = left.w * zoom;
  const h = (w * d.values.height) / d.values.width;
  return { box: left, space: spaceIn("screen", d.values, { x: left.x + (left.w - w) / 2, y: left.y + (left.h - h) / 2, w, h }, d.canvas, d.bounds) };
}

function mask(read: VertexRead): Float32Array {
  const out = new Float32Array(read.vertices * 4);
  read.shared.first.forEach((first, i) => {
    out[i * 4 + 3] = first === i ? 1 : 0;
  });
  return out;
}

function arrow(sheet: Sheet, at: readonly [number, number], to: readonly [number, number], tone: Tone, dash: readonly number[]): void {
  sheet.line([at, to], { tone, width: 1.75, dash });
  sheet.head(to[0], to[1], Math.atan2(to[1] - at[1], to[0] - at[0]), 9, tone);
}

function section(sheet: Sheet, d: Draw, box: Box): void {
  const c = cut(d);
  if (!c) return;
  const points = c.segments.flat();
  const xs = [0, ...points.map((p) => p[0])];
  const ys = [0, ...points.map((p) => p[1])];
  const reach = 0.42;
  for (const n of [c.right, c.stretched]) {
    xs.push(n[0] * reach * 1.25);
    ys.push(n[1] * reach * 1.25);
  }
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const area = { x: box.x + 10, y: box.y + 6, w: box.w - 20, h: box.h - (d.phone ? 44 : 60) };
  const s = Math.min(area.w / (x1 - x0), area.h / (y1 - y0));
  const put = (p: readonly [number, number]): readonly [number, number] => [area.x + area.w / 2 + (p[0] - (x0 + x1) / 2) * s, area.y + area.h / 2 - (p[1] - (y0 + y1) / 2) * s];
  const o = put([0, 0]);
  for (const [a, b] of c.segments) sheet.line([put(a), put(b)], { tone: "text", alpha: 0.75, width: 1.25 });
  const tangent = 0.36;
  sheet.line([put([c.surface[0] * tangent, c.surface[1] * tangent]), put([-c.surface[0] * tangent, -c.surface[1] * tangent])], { tone: "text", alpha: 0.6, dash: [3, 3] });
  const t = d.motion.get("swing", 1);
  arrow(sheet, o, put([c.stretched[0] * reach, c.stretched[1] * reach]), "coral", [4, 3]);
  const m = [c.stretched[0] + (c.right[0] - c.stretched[0]) * t, c.stretched[1] + (c.right[1] - c.stretched[1]) * t] as const;
  const l = Math.hypot(m[0], m[1]) || 1;
  const n = [m[0] / l, m[1] / l] as const;
  arrow(sheet, o, put([n[0] * reach, n[1] * reach]), "cyan", []);
  if (t >= 1) {
    const q = 0.055;
    const sign = c.surface[0] * c.stretched[0] + c.surface[1] * c.stretched[1] > 0 ? -1 : 1;
    const u = [c.surface[0] * q * sign, c.surface[1] * q * sign] as const;
    sheet.line([put([n[0] * q, n[1] * q]), put([n[0] * q + u[0], n[1] * q + u[1]]), put(u)], { tone: "cyan" });
  }
  sheet.dot(o[0], o[1], 3.4, "cyan");
  const y = box.y + box.h - (d.phone ? 20 : 24);
  const row = (k: number, tone: Tone, name: string, angle: number): void => {
    sheet.line([[box.x, y + k * 17 - 4], [box.x + 14, y + k * 17 - 4]], { tone, width: 1.75, dash: k ? [] : [4, 3] });
    sheet.text(name, box.x + 20, y + k * 17, { tone: "text", alpha: 0.85 });
    sheet.text(`${angle.toFixed(0)} deg`, box.x + box.w, y + k * 17, { mono: true, tone, align: "right" });
  };
  row(0, "coral", d.phone ? "scaled" : "scaled like positions", c.angles.stretched);
  row(1, "cyan", "returned", c.angles.returned);
}

export const normalsScene: Scene = {
  enter(m) {
    m.go("swing", 1, 1300, { from: 0, delay: 900, ease: easeInOut });
  },
  frame(pass, d) {
    const p = panel(d);
    const box = d.surface.pixels(whole(d));
    const pictures = d.tools!.pictures;
    scissor(pass, d, p.box);
    drawMesh(pass, d, p.space, { line: ink("text", 0.2), cull: d.scene.cull });
    if (d.read && d.read.outputs.some((o) => o.name === "normal")) {
      tintOnce(d, d.read.shared, () => mask(d.read!));
      const look = {
        from: p.space,
        to: { matrix: placeRead(d.read).matrix ?? identity(), origin: "clip" as const },
        observer: d.values.viewProj,
        value: d.slot("normal"),
        grow: 0.17,
        cull: d.scene.cull,
        nudge: 0.01,
      };
      pictures.draw(pass, "hairs", box, { ...look, t: 0, color: ink("coral", 0.8), width: 0.9 * d.surface.dpr });
      pictures.draw(pass, "hairs", box, { ...look, t: d.motion.get("swing", 1), color: ink("cyan", 0.95), width: 1.1 * d.surface.dpr });
    }
    markVertex(pass, d, p.space);
    scissor(pass, d, null);
  },
  paint(sheet, d) {
    const { right } = boxes(d);
    caption(sheet, 0, 12, "Two normals per vertex", d.phone ? "" : "scaled like positions, and returned");
    caption(sheet, right.x, 12, d.phone ? "Cut" : "Cut through the picked vertex", d.phone ? "" : "angle to the surface");
    if (d.live) section(sheet, d, right);
  },
  panels: (d) => [panel(d)],
  label(d) {
    const c = cut(d);
    return c ? `Returned normal ${c.angles.returned.toFixed(0)} degrees from the surface, scaled normal ${c.angles.stretched.toFixed(0)} degrees` : "";
  },
};
