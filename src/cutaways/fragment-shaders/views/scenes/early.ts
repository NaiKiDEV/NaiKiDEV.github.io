import type { Gpu } from "../../../shaders/gpu.ts";
import { linear, span } from "../../../shaders/motion.ts";
import { pictureTextures } from "../../../shaders/pipeline/picture.ts";
import type { Program } from "../../../shaders/program.ts";
import type { Scene as GpuScene } from "../../../shaders/scene.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { drawEdges, foot, legend, markPick, picture, title, type Draw, type Scene } from "../kit.ts";
import { countCards, timeVariant, type CardCount, type Times } from "../timing.ts";

const CARDS = 8;

export function earlyScene(gpu: Gpu, scene: GpuScene): Scene {
  let cards: CardCount[] = [];
  let times: Times | null = null;
  let timed: Program | null = null;

  const bars = (sheet: Sheet, box: Box, d: Draw): void => {
    if (!cards.length) return;
    const most = Math.max(1, ...cards.map((c) => c.shaded));
    const p = d.motion.get("cards", CARDS);
    const room = times ? 78 : 0;
    const row = Math.min(28, (box.h - room) / cards.length);
    const left = box.x + 18;
    const width = box.w - 18 - 44;
    cards.forEach((c, i) => {
      const t = span(p, i, i + 1);
      const y = box.y + i * row;
      const h = Math.min(13, row - 6);
      sheet.text(String(i + 1), box.x, y + h, { mono: true, tone: "muted" });
      if (t <= 0) return;
      const full = (c.shaded / most) * width * t;
      const kept = (c.passed / most) * width * t;
      sheet.block({ x: left, y: y + 1, w: kept, h }, "text", 0.75);
      const lost = { x: left + kept, y: y + 1, w: full - kept, h };
      if (lost.w > 1) {
        sheet.hatch(lost, "coral", 0.95, 4);
        sheet.frame(lost, { tone: "coral", alpha: 0.7 });
      }
      sheet.text(c.shaded.toLocaleString("en-US"), box.x + box.w, y + h, { mono: true, align: "right", alpha: t });
    });
    if (!times) return;
    const y = box.y + row * cards.length + 24;
    title(sheet, box.x, "Render pass on this GPU", `${times.width} x ${times.height}`, y);
    ([["writes depth", times.own], ["leaves depth alone", times.other]] as const).forEach(([name, ms], i) => {
      const top = y + 11 + i * 21;
      sheet.text(name, box.x, top + 10, { tone: i === 0 && d.focus.has("code:frag_depth") ? "cyan" : "muted" });
      const from = box.x + 104;
      const w = box.w - 104 - 58;
      sheet.block({ x: from, y: top + 2, w: Math.max(1, (ms / Math.max(times!.own, times!.other)) * w), h: 9 }, "text", 0.6);
      sheet.text(`${ms.toFixed(2)} ms`, box.x + box.w, top + 10, { mono: true, align: "right" });
    });
  };

  return {
    detail: "Cards",
    plan: { across: 120, side: "wide" },
    enter(m) {
      m.set("zoom", 0);
      m.go("cards", CARDS, 4200, { from: 0, delay: 300, ease: linear });
    },
    async inspect(read) {
      const passed = await countCards(read.probe, CARDS);
      const r = read.pipeline.raster;
      if (!passed || !r) return;
      const each = Math.ceil(r.triangles / CARDS);
      cards = passed.map((n, i) => {
        let shaded = 0;
        for (let t = i * each; t < Math.min(r.triangles, (i + 1) * each); t++) shaded += r.front[t]! + r.back[t]!;
        return { shaded, passed: n };
      });
      if (timed === read.probe.program) return;
      timed = read.probe.program;
      times = await timeVariant(gpu, scene, read.probe.program, read.probe);
    },
    encode(f, d) {
      if (d.motion.moving("cards")) d.kit.encodeLive(f, ["frame", "shade"], (d.motion.get("cards") / CARDS) * Math.floor((f.scene.mesh?.count ?? 0) / 3));
    },
    frame(pass, d) {
      const { kit } = d;
      if (!kit.full) return;
      const from = d.motion.moving("cards") && kit.live ? kit.live : kit.full;
      const views = pictureTextures(from, kit.blankWaves);
      picture(pass, d, d.plan.picture, d.view.source, { mode: "layers", amount: 1 }, views);
      picture(pass, d, d.plan.picture, d.view.source, { mode: "hidden" }, views);
      drawEdges(pass, d, { alpha: 0.2 });
    },
    paint(sheet, d) {
      title(sheet, 0, "Eight cards, nearest first");
      markPick(sheet, d);
      sheet.frame(d.plan.picture, { tone: "line-strong" });
      legend(sheet, 0, foot(d), [{ mark: "hatch", tone: "coral", text: "hidden after shading, thicker for more layers" }]);
      if (!d.plan.side) return;
      title(sheet, d.plan.side.x, "Fragments shaded per card");
      bars(sheet, { ...d.plan.side, y: d.plan.side.y + 2 }, d);
    },
    aside: (sheet, box, d) => bars(sheet, box, d),
    label() {
      const shaded = cards.reduce((n, c) => n + c.shaded, 0);
      const passed = cards.reduce((n, c) => n + c.passed, 0);
      return shaded ? `Eight cards drawn from front to back. ${shaded} fragments are shaded and ${passed} are visible` : "Eight cards drawn from front to back";
    },
  };
}
