import { linear, span } from "../../../shaders/motion.ts";
import { css } from "../../../shaders/palette.ts";
import { pictureTextures } from "../../../shaders/pipeline/picture.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { drawEdges, foot, legend, markPick, picture, title, type Draw, type Scene } from "../kit.ts";

const CHANNELS: readonly (readonly [string, string])[] = [
  ["r", "rgb(226 112 98)"],
  ["g", "rgb(132 190 112)"],
  ["b", "rgb(108 152 226)"],
];

function layersOf(d: Draw): number {
  return Math.max(1, Math.floor((d.read?.probe.triangles ?? 12) / 2));
}

function sums(sheet: Sheet, box: Box, d: Draw): void {
  const steps = d.read?.pipeline.steps ?? [];
  if (!d.live) return;
  if (!steps.length) {
    sheet.text("No layer at this pixel", box.x, box.y + 14, { tone: "muted" });
    return;
  }
  const lit = d.focus.has("px:stored") || d.focus.has("px:outputs");
  const p = d.motion.get("cards", 1) * layersOf(d) * 2;
  const row = Math.min(66, (box.h - 34) / steps.length);
  const left = box.x + 32;
  const width = box.w - 32 - 34;
  const bar = Math.min(12, (row - 14) / 3);
  steps.forEach((s, i) => {
    const t = span(p, s.triangle, s.triangle + 1.4);
    const y = box.y + i * row;
    if (t <= 0) return;
    CHANNELS.forEach(([name, color], k) => {
      const from = s.before[k] ?? 0;
      const to = from + ((s.after[k] ?? 0) - from) * t;
      const at = { x: left, y: y + k * (bar + 2), h: bar };
      sheet.text(name, left - 5, at.y + bar / 2 + 4, { mono: true, tone: "muted", align: "right" });
      sheet.ctx.globalAlpha = 0.34;
      sheet.paint(color, { ...at, w: Math.min(from, to) * width });
      sheet.ctx.globalAlpha = 1;
      sheet.paint(color, { ...at, x: left + Math.min(from, to) * width, w: Math.max(0.5, Math.abs(to - from) * width) });
    });
    sheet.text(String(i + 1), box.x, y + bar * 1.5 + 6, { mono: true, tone: lit ? "cyan" : "muted" });
    const sw = { x: box.x + box.w - 22, y, w: 22, h: bar * 3 + 4 };
    if (t >= 1) {
      sheet.paint(css(s.after), sw);
      sheet.frame(sw, { tone: lit ? "cyan" : "line-strong" });
    }
  });
  const bottom = box.y + row * steps.length + 4;
  sheet.line([[left, bottom], [left + width, bottom]], { tone: "line-strong" });
  [0, 0.5, 1].forEach((v) => {
    const x = left + v * width;
    sheet.line([[x, bottom - 4], [x, bottom]], { tone: "muted" });
    sheet.text(String(v), x, bottom + 14, { mono: true, tone: "muted", align: v === 0 ? "left" : v === 1 ? "right" : "center" });
  });
}

export function blendingScene(): Scene {
  return {
    detail: "Sum",
    plan: { across: 240, side: "wide" },
    enter(m) {
      m.set("zoom", 0);
      m.go("cards", 1, 4200, { from: 0, delay: 300, ease: linear });
    },
    encode(f, d) {
      if (d.motion.moving("cards")) d.kit.encodeLive(f, ["frame"], d.motion.get("cards") * Math.floor((f.scene.mesh?.count ?? 0) / 3));
    },
    frame(pass, d) {
      const { kit } = d;
      if (!kit.full) return;
      const from = d.motion.moving("cards") && kit.live ? kit.live : kit.full;
      picture(pass, d, d.plan.picture, d.view.source, { mode: "layers", amount: 1 }, pictureTextures(from, kit.blankWaves));
      drawEdges(pass, d, { alpha: 0.22, back: 0.22 });
    },
    paint(sheet, d) {
      const mode = d.scene.blend;
      title(sheet, 0, "Render target", mode === "add" ? "additive blending" : mode === "alpha" ? "alpha blending" : "blending off");
      markPick(sheet, d);
      sheet.frame(d.plan.picture, { tone: "line-strong" });
      legend(sheet, 0, foot(d), [{ mark: "line", tone: "cyan", text: "triangle drawn last at the pixel" }]);
      if (!d.plan.side) return;
      title(sheet, d.plan.side.x, "Stored colour after each layer");
      sums(sheet, { ...d.plan.side, y: d.plan.side.y + 4 }, d);
    },
    aside: (sheet, box, d) => sums(sheet, box, d),
    label: (d) => `Sprites blended into the target. ${d.read?.pipeline.steps.length ?? 0} layers at the picked pixel`,
  };
}
