import { easeInOut } from "../../../shaders/motion.ts";
import { ink } from "../../../shaders/palette.ts";
import type { Box } from "../../../shaders/sheet.ts";
import { spaceIn } from "../../spaces.ts";
import { drawImage, markVertex, scissor, whole, type Draw, type Panel, type Scene } from "../kit.ts";
import { caption } from "../marks.ts";

const FOCUS: readonly [number, number] = [0.72, 0.52];
const ZOOM = 2.1;
const FOOT = 58;

interface Parts {
  readonly boxes: readonly [Box, Box];
  readonly images: readonly [Box, Box];
}

function parts(d: Draw): Parts {
  const gap = 14;
  const w = (d.canvas.w - gap) / 2;
  const h = d.canvas.h - 34 - FOOT;
  const ratio = d.values.width / d.values.height;
  const z = 1 + (ZOOM - 1) * d.motion.get("closer", 1);
  const fit = Math.max(w, h * ratio * 0.7);
  const wide = fit * z;
  const tall = wide / ratio;
  const k = (z - 1) / (ZOOM - 1);
  const image = (b: Box): Box => {
    const fx = 0.5 + (FOCUS[0] - 0.5) * k;
    const fy = 0.5 + (FOCUS[1] - 0.5) * k;
    return { x: b.x + b.w / 2 - fx * wide, y: b.y + b.h / 2 - fy * tall, w: wide, h: tall };
  };
  const boxes = [
    { x: 0, y: 34, w, h },
    { x: w + gap, y: 34, w, h },
  ] as const;
  return { boxes, images: [image(boxes[0]), image(boxes[1])] };
}

export const costScene: Scene = {
  enter(m) {
    m.go("closer", 1, 1300, { from: 0, delay: 500, ease: easeInOut });
  },
  frame(pass, d) {
    const { boxes, images } = parts(d);
    images.forEach((image, i) => {
      scissor(pass, d, boxes[i]!);
      const other = i === 1 ? d.compare?.view : undefined;
      if (i === 0 || other) drawImage(pass, d, image, 1, other);
      const space = spaceIn("screen", d.values, image, d.canvas, d.bounds);
      const box = d.surface.pixels(whole(d));
      if (i === 0) {
        d.tools!.pictures.draw(pass, "edges", box, { from: space, color: ink("text", 0.3), back: [0, 0, 0, 0], width: 0.9 * d.surface.dpr, cull: d.scene.cull });
        d.tools!.pictures.draw(pass, "beads", box, { from: space, color: ink("text"), width: 2.6 * d.surface.dpr, value: d.slot("light"), scheme: "light", cull: d.scene.cull });
      }
      markVertex(pass, d, space);
    });
    scissor(pass, d, null);
  },
  paint(sheet, d) {
    const { boxes } = parts(d);
    const fragments = d.compare?.fragments ?? 0;
    caption(sheet, 0, 12, "Lighting in the vertex shader");
    caption(sheet, boxes[1].x, 12, d.phone ? "In the fragment shader" : "Lighting in the fragment shader");
    for (const b of boxes) sheet.frame(b, { tone: "line-strong" });
    const most = Math.max(fragments, d.vertices);
    [d.vertices, fragments].forEach((count, i) => {
      const b = boxes[i]!;
      const y = b.y + b.h + 12;
      sheet.frame({ x: b.x, y, w: b.w, h: 10 }, { tone: "line" });
      if (count && most) sheet.block({ x: b.x, y, w: (b.w * count) / most, h: 10 }, "text", 0.8);
      if (count) sheet.text(`${count.toLocaleString("en-US")} times per frame`, b.x, y + 28, { tone: "text" });
    });
  },
  panels(d): readonly Panel[] {
    const { boxes, images } = parts(d);
    return boxes.map((box, i) => ({ box, space: spaceIn("screen", d.values, images[i]!, d.canvas, d.bounds) }));
  },
};
