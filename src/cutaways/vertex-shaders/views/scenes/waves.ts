import { easeInOut } from "../../../shaders/motion.ts";
import { chain } from "../../../shaders/matrix.ts";
import { ink } from "../../../shaders/palette.ts";
import type { Space } from "../../../shaders/pictures.ts";
import { spaceIn } from "../../spaces.ts";
import { depthOnly, drawImage, drawMesh, markTriangle, markVertex, scissor, whole, type Draw, type Scene } from "../kit.ts";
import { caption } from "../marks.ts";

function spaces(d: Draw): { rest: Space; moved: Space } {
  const moved = spaceIn("screen", d.values, whole(d), d.canvas, d.bounds);
  return { rest: { matrix: chain(moved.matrix, d.values.viewProj), origin: "object" }, moved };
}

export const wavesScene: Scene = {
  enter(m) {
    m.go("rise", 1, 1600, { from: 0, delay: 400, ease: easeInOut });
  },
  frame(pass, d) {
    const { rest, moved } = spaces(d);
    const t = d.motion.get("rise", 1);
    const box = d.surface.pixels(whole(d));
    const p = d.tools!.pictures;
    scissor(pass, d, null);
    if (t >= 1) {
      drawImage(pass, d, whole(d));
      depthOnly(pass, d, moved);
      p.draw(pass, "edges", box, { from: moved, color: ink("bg", 0.4), back: ink("bg", 0.4), width: 0.8 * d.surface.dpr, nudge: 0.0015 }, true);
    } else drawMesh(pass, d, rest, { to: moved, t, line: ink("text", 0.45), nudge: 0.001 });
    p.draw(pass, "points", box, { from: rest, color: ink("text", 0.5), width: 0.8 * d.surface.dpr });
    if (d.vertex < 0) return;
    const range = [d.vertex, d.vertex + 1] as const;
    markTriangle(pass, d, rest, { to: moved, t });
    p.draw(pass, "links", box, { from: rest, to: moved, grow: t, range, color: ink("cyan"), width: 1.5 * d.surface.dpr });
    p.draw(pass, "points", box, { from: rest, range, color: ink("bg"), width: 4.4 * d.surface.dpr });
    p.draw(pass, "points", box, { from: rest, range, color: ink("sand"), width: 3 * d.surface.dpr });
    markVertex(pass, d, rest, { to: moved, t });
  },
  paint(sheet, d) {
    caption(sheet, 0, 12, "Water patch", `${(d.vertices / 3).toLocaleString("en-US")} triangles`);
    const y = d.canvas.h - 6;
    sheet.block({ x: 0, y: y - 14, w: 220, h: 20 }, "bg", 0.75);
    sheet.dot(4, y - 4, 3, "sand");
    sheet.text("stored position", 12, y);
    sheet.dot(112, y - 4, 3, "cyan");
    sheet.text("returned position", 120, y);
  },
  panels: (d) => [{ box: whole(d), space: spaces(d).moved }],
};
