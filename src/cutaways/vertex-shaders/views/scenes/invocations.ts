import { easeInOut } from "../../../shaders/motion.ts";
import { ink } from "../../../shaders/palette.ts";
import type { Look } from "../../../shaders/pictures.ts";
import type { Box } from "../../../shaders/sheet.ts";
import { placeIn, spaceIn } from "../../spaces.ts";
import { markVertex, mixSpots, scissor, whole, type Draw, type Panel, type Scene } from "../kit.ts";
import { caption, coordText, tag } from "../marks.ts";
import { clipOf, stored } from "../read.ts";

function boxes(d: Draw): { left: Box; right: Box } {
  const { w, h } = d.canvas;
  const gap = d.phone ? 30 : 84;
  const side = (w - gap) / 2;
  return { left: { x: 0, y: 38, w: side, h: h - 40 }, right: { x: side + gap, y: 38, w: side, h: h - 40 } };
}

function imageBox(d: Draw, b: Box): Box {
  const w = b.w * 1.58;
  const h = (w * d.values.height) / d.values.width;
  return { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h };
}

function panels(d: Draw): readonly [Panel, Panel] {
  const b = boxes(d);
  return [
    { box: b.left, space: spaceIn("object", d.values, { x: b.left.x + 14, y: b.left.y + 14, w: b.left.w - 28, h: b.left.h - 28 }, d.canvas, d.bounds, { look: { yaw: 0.4, pitch: 0.72 } }) },
    { box: b.right, space: spaceIn("screen", d.values, imageBox(d, b.right), d.canvas, d.bounds) },
  ];
}

export const invocationsScene: Scene = {
  enter(m) {
    m.go("run", 1, 1500, { from: 0, delay: 300, ease: easeInOut });
  },
  frame(pass, d) {
    const [from, to] = panels(d);
    const t = d.motion.get("run", 1);
    const box = d.surface.pixels(whole(d));
    const p = d.tools!.pictures;
    const dot = (d.phone ? 0.85 : 1.35) * d.surface.dpr;
    scissor(pass, d, null);
    p.draw(pass, "points", box, { from: from.space, color: ink("text", 0.75), width: dot });
    if (d.vertex >= 0) {
      const first = d.vertex - (d.vertex % 3);
      const link: Pick<Look, "from" | "to" | "grow" | "width"> = { from: from.space, to: to.space, grow: t, width: d.surface.dpr };
      p.draw(pass, "links", box, { ...link, color: ink("text", 0.3), range: [first, first + 3] });
      p.draw(pass, "links", box, { ...link, color: ink("cyan", 0.9), range: [d.vertex, d.vertex + 1] });
    }
    p.draw(pass, "points", box, { from: from.space, to: to.space, t, color: ink("text", 0.75), width: dot });
    markVertex(pass, d, from.space);
    markVertex(pass, d, from.space, { to: to.space, t });
  },
  paint(sheet, d) {
    const [from, to] = panels(d);
    caption(sheet, 0, 12, "Vertex buffer", `${d.vertices.toLocaleString("en-US")} vertices`);
    caption(sheet, to.box.x, 12, "Render target", "returned positions");
    if (!d.live || d.vertex < 0) return;
    const at = (panel: Panel, i: number): readonly number[] => placeIn(panel.space, d.canvas, stored(d.read!, i, 0, 3), clipOf(d.read!, i));
    const a = at(from, d.vertex);
    const b = at(to, d.vertex);
    const t = d.motion.get("run", 1);
    tag(sheet, a[0]!, a[1]!, coordText("object", d.read!, d.vertex), from.box, d.phone ? 0 : 1);
    if (t < 1) return;
    const middle = mixSpots(a, b, 0.5);
    sheet.text(`${d.entry}`, middle[0], middle[1] - 7, { mono: true, tone: "cyan", align: "center", back: true });
    tag(sheet, b[0]!, b[1]!, coordText("screen", d.read!, d.vertex).split(", ").slice(0, 2).join(", "), to.box, d.phone ? 0 : 1);
  },
  panels,
};
