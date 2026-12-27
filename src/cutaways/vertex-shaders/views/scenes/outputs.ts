import { easeInOut } from "../../../shaders/motion.ts";
import { ink } from "../../../shaders/palette.ts";
import type { Scheme } from "../../../shaders/pictures.ts";
import type { StageOutput } from "../../../shaders/vertex-stage.ts";
import { spaceIn } from "../../spaces.ts";
import { markVertex, scissor, whole, type Draw, type Panel, type Scene } from "../kit.ts";
import { fixed } from "../marks.ts";
import { output } from "../read.ts";
import { screenBox } from "./spaces.ts";

const SIZES: Record<string, number> = { f32: 1, vec2f: 2, vec3f: 3, vec4f: 4 };
const GAP = 14;
const FOOT = 20;
const ZOOM = 1.18;

function scheme(o: StageOutput): Scheme {
  if (o.builtin === "position") return "distance";
  if (o.type === "vec2f") return "uv";
  return o.type === "f32" ? "light" : "signed";
}

function panels(d: Draw): readonly Panel[] {
  const n = Math.min(4, d.read?.outputs.length ?? 0);
  const across = n > 1 ? 2 : 1;
  const down = Math.ceil(n / across);
  const w = (d.canvas.w - GAP * (across - 1)) / across;
  const h = (d.canvas.h - GAP * (down - 1)) / down;
  return Array.from({ length: n }, (_, i) => {
    const box = { x: (i % across) * (w + GAP), y: Math.floor(i / across) * (h + GAP), w, h: h - FOOT };
    const full = screenBox(d, box);
    const image = { x: full.x - (full.w * (ZOOM - 1)) / 2, y: full.y - (full.h * (ZOOM - 1)) / 2, w: full.w * ZOOM, h: full.h * ZOOM };
    return { box, space: spaceIn("screen", d.values, image, d.canvas, d.bounds) };
  });
}

export const outputsScene: Scene = {
  enter(m) {
    m.go("spread", 1, 1500, { from: 0, delay: 500, ease: easeInOut });
  },
  frame(pass, d) {
    if (!d.read) return;
    const box = d.surface.pixels(whole(d));
    const grow = d.motion.get("spread", 1);
    const p = d.tools!.pictures;
    panels(d).forEach((panel, slot) => {
      const o = d.read!.outputs[slot]!;
      const look = { from: panel.space, color: ink("text"), value: slot, scheme: scheme(o), cull: d.scene.cull, culled: [d.values.near, d.values.far, 0, 0] as const };
      scissor(pass, d, panel.box);
      p.draw(pass, "shade", box, { ...look, width: 1, grow }, true);
      if (grow < 1) p.draw(pass, "beads", box, { ...look, width: 2.1 * d.surface.dpr });
      p.draw(pass, "edges", box, { from: panel.space, color: ink("bg", 0.3), back: [0, 0, 0, 0], width: 0.7 * d.surface.dpr, nudge: 0.001, cull: d.scene.cull }, true);
      markVertex(pass, d, panel.space, { size: 3 });
    });
    scissor(pass, d, null);
  },
  paint(sheet, d) {
    if (!d.read) return;
    panels(d).forEach((panel, slot) => {
      const o = d.read!.outputs[slot]!;
      const b = panel.box;
      const on = d.focus.has(`vx:out:${o.name}`) || (d.focus.has("vx:outputs") && o.builtin !== "position");
      sheet.frame(b, { tone: on ? "cyan" : "line-strong" });
      const y = b.y + b.h + 14;
      sheet.text(o.name, b.x, y, { mono: true, tone: on ? "cyan" : "text" });
      if (d.live && d.vertex >= 0 && !d.phone) sheet.text(fixed(output(d.read!, d.vertex, slot).slice(0, SIZES[o.type] ?? 4)), b.x + b.w, y, { mono: true, tone: "cyan", align: "right" });
      if (o.builtin && !d.phone) sheet.text("brightness is w", b.x + 8, b.y + 16, { tone: "muted" });
    });
  },
  panels,
};
