import { easeOut } from "../../../shaders/motion.ts";
import { chain, transform, type V4 } from "../../../shaders/matrix.ts";
import { ink } from "../../../shaders/palette.ts";
import type { Ink, Space } from "../../../shaders/pictures.ts";
import type { Box } from "../../../shaders/sheet.ts";
import { eyeClip, spaceIn, volume } from "../../spaces.ts";
import { drawImage, markTriangle, markVertex, scissor, whole, type Draw, type Panel, type Scene } from "../kit.ts";
import { caption, coords, spotIn, volumeLines } from "../marks.ts";
import type { VertexRead } from "../read.ts";

interface Parts {
  readonly left: Box;
  readonly right: Box;
  readonly image: Box;
  readonly world: Space;
  readonly screen: Space;
}

function parts(d: Draw): Parts {
  const { w, h } = d.canvas;
  const split = Math.round(w * 0.56);
  const left = { x: 0, y: 34, w: split, h: h - 36 };
  const right = { x: split + 14, y: 34, w: w - split - 14, h: h - 36 };
  const wide = right.h * (d.values.width / d.values.height);
  const cover = Math.max(right.w, wide * 0.72);
  const tall = (cover * d.values.height) / d.values.width;
  const image = { x: right.x + (right.w - cover) / 2, y: right.y + (right.h - tall) / 2, w: cover, h: tall };
  const m = d.values;
  const around: V4[] = [eyeClip(m), ...d.bounds.map((b) => transform(m.viewProj, transform(m.model, b))), ...volume(m).slice(0, 4)];
  return {
    left,
    right,
    image,
    world: spaceIn("world", m, { x: 26, y: 48, w: split - 40, h: h - 68 }, d.canvas, d.bounds, { look: { yaw: 1.05, pitch: 0.3 }, around }),
    screen: spaceIn("screen", m, image, d.canvas, d.bounds),
  };
}

const measured = new WeakMap<VertexRead, { world: [number, number]; screen: [number, number] }>();

function widths(d: Draw): { world: [number, number]; screen: [number, number] } {
  const read = d.read!;
  const known = measured.get(read);
  if (known) return known;
  const out: { world: [number, number]; screen: [number, number] } = { world: [Infinity, 0], screen: [Infinity, 0] };
  for (let i = 0; i + 1 < read.vertices; i += 6) {
    for (const id of ["world", "screen"] as const) {
      const a = coords(id, read, i);
      const b = coords(id, read, i + 1);
      const size = Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, id === "world" ? a[2]! - b[2]! : 0);
      out[id][0] = Math.min(out[id][0], size);
      out[id][1] = Math.max(out[id][1], size);
    }
  }
  measured.set(read, out);
  return out;
}

function range([low, high]: readonly [number, number], digits: number): string {
  const a = low.toFixed(digits);
  const b = high.toFixed(digits);
  return a === b ? a : `${a} to ${b}`;
}

function centres(d: Draw, space: Space): Space {
  return { matrix: chain(space.matrix, d.values.viewProj, d.values.model), origin: "object" };
}

export const billboardsScene: Scene = {
  enter(m) {
    m.go("push", 1, 1100, { from: 0, delay: 500, ease: easeOut });
  },
  frame(pass, d) {
    const s = parts(d);
    const t = d.motion.get("push", 1);
    const box = d.surface.pixels(whole(d));
    const p = d.tools!.pictures;
    for (const [area, space] of [[s.left, s.world], [s.right, s.screen]] as const) {
      const from = centres(d, space);
      scissor(pass, d, area);
      if (space === s.screen && t >= 1) drawImage(pass, d, s.image);
      const done = space === s.screen && t >= 1;
      if (!done) {
        const face: Ink = [0.33, 0.5, 0.57, 1];
        p.draw(pass, "fill", box, { from, to: space, t, color: face, back: face, width: 1, light: [0, 0, 1] }, true);
        p.draw(pass, "edges", box, { from, to: space, t, color: ink("bg"), back: ink("bg"), width: 0.9 * d.surface.dpr, nudge: 0.001 }, true);
      }
      p.draw(pass, "points", box, { from, color: ink(done ? "bg" : "text"), width: 1 * d.surface.dpr });
      if (d.vertex < 0) continue;
      const quad = Math.floor(d.vertex / 6) * 6;
      p.draw(pass, "links", box, { from, to: space, grow: t, range: [quad, quad + 6], color: ink("cyan", 0.8), width: 1.1 * d.surface.dpr });
      markTriangle(pass, d, from, { to: space, t });
      markVertex(pass, d, from, { to: space, t });
    }
    scissor(pass, d, null);
  },
  paint(sheet, d) {
    const s = parts(d);
    const spot = spotIn(s.world, d.canvas);
    sheet.clip(s.left, () => volumeLines(sheet, d.values, spot, 0.6, 1));
    const eye = spot(eyeClip(d.values));
    sheet.text("camera", eye[0]!, eye[1]! + 18, { mono: true, tone: "blue", align: "center", back: true });
    const size = d.live ? widths(d) : null;
    caption(sheet, 0, 12, "World space", size ? `quads ${range(size.world, 3)} wide` : "");
    caption(sheet, s.right.x, 12, "Render target", size ? `quads ${range(size.screen, 0)} pixels wide` : "");
    sheet.frame(s.right, { tone: "line-strong" });
  },
  panels(d): readonly Panel[] {
    const s = parts(d);
    return [
      { box: s.left, space: s.world },
      { box: s.right, space: s.screen },
    ];
  },
};
