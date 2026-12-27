import { easeInOut } from "../../../shaders/motion.ts";
import { ink } from "../../../shaders/palette.ts";
import type { Space } from "../../../shaders/pictures.ts";
import type { Box } from "../../../shaders/sheet.ts";
import { transform, type V4 } from "../../../shaders/matrix.ts";
import { onPlane, placeIn, spaceIn } from "../../spaces.ts";
import { drawImage, drawMesh, markTriangle, markVertex, scissor, type Draw, type Panel, type Scene } from "../kit.ts";
import { caption, coordText, fixed, spotIn, tag, volumeLines } from "../marks.ts";
import { clipOf, coordsOnPlane } from "../read.ts";
import { screenBox } from "./spaces.ts";

interface Parts {
  readonly left: Box;
  readonly right: Box;
  readonly clip: Space;
  readonly plane: Space;
  readonly screen: Space;
}

function parts(d: Draw): Parts {
  const { w, h } = d.canvas;
  const split = Math.round(w * (d.phone ? 0.5 : 0.56));
  const left = { x: 0, y: 34, w: split, h: h - 40 };
  const right = screenBox(d, { x: split + 26, y: 34, w: w - split - 26, h: h - 56 });
  const m = d.values;
  const mvp = d.bounds.map((b) => transform(m.viewProj, transform(m.model, b)));
  const around: V4[] = [[0, 0, 0, 0], ...mvp, ...([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => [x, y, 0, 1] as V4)];
  const clip = spaceIn("clip", m, { x: left.x + 14, y: left.y + 14, w: left.w - 24, h: left.h - 34 }, d.canvas, d.bounds, { look: { yaw: 1.02, pitch: 0.3 }, around });
  return { left, right, clip, plane: { matrix: onPlane(clip.matrix), origin: "clip" }, screen: spaceIn("screen", m, right, d.canvas, d.bounds) };
}

export const divideScene: Scene = {
  enter(m) {
    m.go("divide", 1, 1500, { from: 0, delay: 500, ease: easeInOut });
    m.go("viewport", 1, 1000, { from: 0, delay: 2300, ease: easeInOut });
  },
  frame(pass, d) {
    const s = parts(d);
    const k = d.motion.get("divide", 1);
    const v = d.motion.get("viewport", 1);
    scissor(pass, d, s.left);
    drawMesh(pass, d, s.clip, { line: ink("text", 0.3) });
    markTriangle(pass, d, s.clip);
    markVertex(pass, d, s.clip);
    if (k > 0) {
      drawMesh(pass, d, s.clip, { to: s.plane, t: k, face: null, line: ink("text", 0.5), width: 0.7, cull: d.scene.cull });
      markTriangle(pass, d, s.clip, { to: s.plane, t: k });
      markVertex(pass, d, s.clip, { to: s.plane, t: k, size: 2.8 });
    }
    scissor(pass, d, null);
    if (v <= 0) return;
    if (v >= 1) drawImage(pass, d, s.right);
    else drawMesh(pass, d, s.plane, { to: s.screen, t: v, face: null, line: ink("text", 0.5), cull: d.scene.cull });
    markTriangle(pass, d, s.plane, { to: s.screen, t: v });
    markVertex(pass, d, s.plane, { to: s.screen, t: v });
  },
  paint(sheet, d) {
    const s = parts(d);
    const v = d.motion.get("viewport", 1);
    const spot = spotIn(s.clip, d.canvas);
    const near = d.focus.has("vx:ndc");
    const far = d.focus.has("vx:framebuffer");
    sheet.clip(s.left, () => {
      volumeLines(sheet, d.values, spot, 0.7, 1);
      const quad = ([[-1, 1], [1, 1], [1, -1], [-1, -1]] as const).map(([x, y]) => {
        const p = spot([x, y, 0, 1]);
        return [p[0]!, p[1]!] as const;
      });
      sheet.fill(quad, "blue", near ? 0.2 : 0.07);
      sheet.line(quad, { tone: "blue", width: near ? 2 : 1.25 }, true);
      const apex = spot([0, 0, 0, 0]);
      sheet.text("w = 0", apex[0]!, apex[1]! + 18, { mono: true, tone: "blue", align: "center", back: true });
      sheet.text("w = 1", quad[2]![0], quad[2]![1] + 16, { mono: true, tone: "blue", align: "center", back: true });
      if (!d.live || d.vertex < 0) return;
      const first = d.vertex - (d.vertex % 3);
      for (let i = first; i < first + 3; i++) {
        const p = spot(clipOf(d.read!, i));
        sheet.line([[apex[0]!, apex[1]!], [p[0]!, p[1]!]], { tone: "cyan", alpha: i === d.vertex ? 0.95 : 0.35 });
      }
    });
    caption(sheet, 0, 12, "Clip space", "x, y and w");
    caption(sheet, s.right.x, 12, "Render target", `${d.values.width} x ${d.values.height} pixels`);
    sheet.frame(s.right, { tone: far ? "cyan" : "line-strong" });
    if (!d.live || d.vertex < 0) return;
    const clip = clipOf(d.read!, d.vertex);
    const at = spot(clip);
    tag(sheet, at[0]!, at[1]!, d.phone ? `w ${clip[3].toFixed(2)}` : fixed(clip), s.left);
    const on = placeIn(s.plane, d.canvas, [], clip);
    if (d.motion.get("divide", 1) >= 1 && !d.phone) sheet.text(fixed(coordsOnPlane(clip)), on[0], on[1] - 12, { mono: true, tone: "cyan", align: "center", back: true });
    if (v < 1) return;
    const px = placeIn(s.screen, d.canvas, [], clip);
    tag(sheet, px[0], px[1], coordText("screen", d.read!, d.vertex).split(", ").slice(0, 2).join(", "), s.right);
  },
  panels(d): readonly Panel[] {
    const s = parts(d);
    return [
      { box: s.right, space: s.screen },
      { box: s.left, space: s.clip },
    ];
  },
};
