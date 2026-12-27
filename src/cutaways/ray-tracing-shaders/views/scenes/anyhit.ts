import { title } from "../../../shaders/draft.ts";
import type { V3 } from "../../../shaders/matrix.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { panelImage } from "../../scene.ts";
import type { Step } from "../../trace.ts";
import { ANY_HIT, along, alphaAt, toObject } from "../../walk.ts";
import { flagRows, groupRow, hitRows, launchRows, shown, sideSplit, split, whole, type Draw, type Scene } from "../kit.ts";
import { imageFrame, notes, pixelMark, tag, worldBase, worldRays } from "../marks.ts";
import { timeline, timelineStep } from "../timeline.ts";
import { View } from "../world.ts";

const CLEAR = 40;

let drawn: HTMLCanvasElement | null = null;

function texture(): HTMLCanvasElement {
  if (drawn) return drawn;
  const { width, height, pixels } = panelImage();
  drawn = document.createElement("canvas");
  drawn.width = width;
  drawn.height = height;
  const image = new ImageData(width, height);
  image.data.set(pixels);
  drawn.getContext("2d")!.putImageData(image, 0, 0);
  return drawn;
}

interface Sample {
  readonly step: Step;
  readonly local: V3;
  readonly alpha: number;
}

function samples(d: Draw): Sample[] {
  if (!d.log) return [];
  return d.log.steps
    .filter((s) => s.kind === "call" && s.shader === ANY_HIT && shown(d, s))
    .map((step) => {
      const local = along(toObject(d.model.instances[step.instance]!.worldToObject, d.log!.rays[step.ray]!), step.t);
      return { step, local, alpha: alphaAt(local) };
    });
}

function sheetBox(right: Box): Box {
  const side = Math.min(right.w, right.h);
  return { x: right.x, y: right.y, w: side, h: side };
}

function alphaMap(sheet: Sheet, d: Draw, b: Box): void {
  sheet.hatch(b, "line-strong", 0.5, 6);
  sheet.ctx.globalAlpha = 0.62;
  sheet.ctx.drawImage(texture(), b.x, b.y, b.w, b.h);
  sheet.ctx.globalAlpha = 1;
  sheet.frame(b, { tone: "line-strong" });
  const spots = samples(d).map((s) => ({ ...s, x: b.x + (s.local[0] * 0.5 + 0.5) * b.w, y: b.y + (s.local[2] * 0.5 + 0.5) * b.h }));
  for (const { step, alpha, x, y } of spots) {
    const tone = step.accepted ? "sand" : "coral";
    for (const [t, w] of [["bg", 5], [tone, 2]] as const) {
      if (step.accepted) sheet.dot(x, y, t === "bg" ? 7.5 : 5, t);
      else {
        sheet.ring(x, y, 7, { tone: t, width: w });
        sheet.cross(x, y, 3.5, { tone: t, width: w });
      }
    }
    const ray = d.log!.rays[step.ray]!;
    const lines = [`${ray.index + 1} ${ray.role}`, `alpha ${alpha.toFixed(2)}, ${step.accepted ? "accepted" : "ignored"}`];
    const left = x > b.x + b.w * 0.6;
    const top = spots.some((s) => s.y > y && s.y < y + CLEAR) ? y - 18 : y - 3;
    lines.forEach((text, i) => {
      const w = sheet.measure(text);
      tag(sheet, left ? x - 13 - w : x + 13, top + i * 15, text, b);
    });
  }
}

export const anyhit: Scene = {
  detail: "Shader calls",
  scope: "all",
  shot: () => ({ eye: [4.3, 2.1, 1.9], at: [1.45, 0.66, -0.45], radius: 1.05 }),
  main(d) {
    const [left] = split(d);
    return { world: { view: new View(d.shot, left), plane: 0 } };
  },
  side: (d) => ({ image: { box: sideSplit(d)[0], crop: whole(d.size) } }),
  paint(sheet, d, at) {
    const [left, right] = split(d);
    const view = at.world!.view;
    title(sheet, left.x, d.area.y - 22, "Panel", "two triangles, not opaque", left.w);
    worldBase(sheet, d, at, "main", [3]);
    sheet.clip(view.box, () => {
      worldRays(sheet, d, view);
      for (const { step } of samples(d)) {
        const [x, y] = view.point(along(d.log!.rays[step.ray]!, step.t));
        if (step.accepted) sheet.dot(x, y, 4, "sand");
        else sheet.ring(x, y, 5, { tone: "coral", width: 1.8 });
      }
    });
    sheet.frame(view.box, { tone: "line" });
    title(sheet, right.x, d.area.y - 22, "Alpha at each call", d.phone ? "" : "hatched where alpha is 0", right.w);
    alphaMap(sheet, d, sheetBox(right));
    notes(sheet, d, [
      { mark: "ring", tone: "coral", text: "hit ignored, traversal goes on" },
      { mark: "dot", tone: "sand", text: "hit accepted" },
      { mark: "dash", tone: "accent", text: "shadow ray" },
    ]);
  },
  aside(sheet, d, at) {
    const [, right] = sideSplit(d);
    imageFrame(sheet, at.image!, "Traced image");
    pixelMark(sheet, d, at.image!);
    title(sheet, right.x, d.aside.y, "Shader calls", "", right.w);
    timeline(sheet, d, right);
  },
  step: (d, x, y, side) => (side ? timelineStep(d, sideSplit(d)[1], x, y) : null),
  rows(d) {
    const own = samples(d).filter((s) => s.step.ray === d.ray?.index);
    return [
      ...launchRows(d),
      { label: "any-hit", text: own.length === 1 ? "1 call" : `${own.length} calls` },
      ...own.slice(0, 2).map((s) => ({ label: "alpha", text: `${s.alpha.toFixed(2)}, ${s.step.accepted ? "accepted" : "ignored"}` })),
      ...hitRows(d),
      ...groupRow(d),
      ...flagRows(d).slice(0, 2),
    ];
  },
  label: (d) => `Panel with holes and ${samples(d).length} any-hit calls, ${samples(d).filter((s) => !s.step.accepted).length} ignored`,
};
