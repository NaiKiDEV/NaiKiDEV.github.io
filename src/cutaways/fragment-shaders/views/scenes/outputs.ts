import { linear } from "../../../shaders/motion.ts";
import type { Scene as GpuScene } from "../../../shaders/scene.ts";
import { inside, type Box, type Sheet } from "../../../shaders/sheet.ts";
import { foot, legend, markPick, picture, title, wholeSource, type Draw, type Scene } from "../kit.ts";
import { TargetSet } from "../targets.ts";

interface Part {
  readonly box: Box;
  readonly name: string;
  readonly target: number;
  readonly id: string;
}

export function outputsScene(scene: GpuScene): Scene {
  const set = new TargetSet(scene);
  let shown = false;

  function partsOf(d: Draw): Part[] {
    const { picture: p, side } = d.plan;
    const s = side!;
    const h = Math.min((s.w * d.plan.target[1]) / d.plan.target[0], (p.h - 26) / 2);
    const w = (h * d.plan.target[0]) / d.plan.target[1];
    const second = s.y + p.h - h;
    return [
      { box: p, name: "Target 0", target: 0, id: "px:out0" },
      { box: { x: s.x, y: s.y, w, h }, name: set.count > 1 ? "Target 1" : "One target", target: 1, id: "px:out1" },
      { box: { x: s.x, y: second, w, h }, name: "Depth", target: -1, id: "" },
    ];
  }

  const place = (d: Draw, b: Box): [number, number] => [b.x + ((d.pick![0] + 0.5) / d.plan.target[0]) * b.w, b.y + ((d.pick![1] + 0.5) / d.plan.target[1]) * b.h];

  function mark(sheet: Sheet, d: Draw, b: Box): void {
    const [x, y] = place(d, b);
    sheet.frame({ x: x - 4, y: y - 4, w: 8, h: 8 }, { tone: "bg", width: 3.5, alpha: 0.7 });
    sheet.frame({ x: x - 4, y: y - 4, w: 8, h: 8 }, { tone: "cyan", width: 1.5 });
  }

  return {
    detail: null,
    plan: { across: 240, side: "always" },
    enter(m) {
      m.set("zoom", 0);
      m.go("draw", 1, 2600, { from: 0, delay: 250, ease: linear });
    },
    prepare: (program) => set.prepare(program),
    encode(f, d) {
      if (f.fresh || d.motion.moving("draw")) shown = set.encode(f, d.motion.get("draw", 1) * Math.floor((f.scene.mesh?.count ?? 0) / 3));
    },
    frame(pass, d) {
      const full = d.kit.full;
      if (!shown || !full) return;
      for (const p of partsOf(d)) {
        const views = set.views(Math.max(0, p.target), full, d.kit.blankWaves);
        if (!views || (p.target === 1 && set.count < 2)) continue;
        picture(pass, d, p.box, wholeSource(d), p.target < 0 ? { mode: "depth" } : { mode: "layers", amount: 1 }, views);
        if (!d.motion.moving("draw")) picture(pass, d, p.box, wholeSource(d), { mode: "holes" }, views);
      }
    },
    paint(sheet, d) {
      const parts = partsOf(d);
      const notes = ["colour", set.count > 1 ? "normal" : "", ""];
      const code = d.source;
      parts.forEach((p, i) => {
        const named = p.target >= 0 ? (new RegExp(`@location\\(${p.target}\\)\\s*(\\w+)\\s*:\\s*vec4f\\s*,?\\s*(?:\\n|\\})`, "g").exec(code.slice(code.indexOf("struct FragmentOut")))?.[1] ?? notes[i]!) : "";
        title(sheet, p.box.x, p.name, d.phone && i > 0 ? "" : named, p.box.y - 11);
        const lit = d.focus.has(p.id) || (p.target >= 0 && d.focus.has("px:outputs"));
        sheet.frame(p.box, { tone: lit ? "cyan" : "line-strong", width: lit ? 2 : 1 });
      });
      if (d.pick) {
        const [a, b, c] = parts.map((p) => place(d, p.box));
        sheet.line([a!, b!], { tone: "cyan", alpha: 0.7 });
        sheet.line([a!, c!], { tone: "cyan", alpha: 0.7 });
        markPick(sheet, d);
        mark(sheet, d, parts[1]!.box);
        mark(sheet, d, parts[2]!.box);
      }
      legend(sheet, 0, foot(d), [{ mark: "hatch", tone: "coral", text: "discarded, nothing written" }]);
    },
    hit(d, x, y) {
      const p = partsOf(d).find((q) => inside(q.box, x, y));
      return p ? [((x - p.box.x) / p.box.w) * d.plan.target[0], ((y - p.box.y) / p.box.h) * d.plan.target[1]] : null;
    },
    label: (d) => `The colour, normal and depth targets one draw writes. The picked fragment ${d.read?.shaded?.[0]?.[0] === null ? "is discarded" : "writes all of them"}`,
  };
}
