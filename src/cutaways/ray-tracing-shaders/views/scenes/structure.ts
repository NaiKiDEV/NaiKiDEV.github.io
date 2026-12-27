import { mixBox, title } from "../../../shaders/draft.ts";
import type { V3 } from "../../../shaders/matrix.ts";
import type { Box } from "../../../shaders/sheet.ts";
import { corners, View } from "../world.ts";
import { PLANE, hitRows, instanceName, launchRows, pointIn, shown, split, stepsOf, testRows, whole, type Draw, type Scene } from "../kit.ts";
import { boxCorners, boxStyle, imageFrame, notes, outline, pixelMark, tag, worldBase, worldBoxes, worldRays } from "../marks.ts";
import { instanceOf, treeStep, twoLevels } from "../tree.ts";

function around(d: Draw, instance: number): Box {
  const [w, h] = d.size;
  const inst = d.model.instances[instance];
  const full = whole(d.size);
  if (!inst || d.model.blases[inst.blas]!.primitives < 3) return full;
  const root = d.model.nodes[d.model.blases[inst.blas]!.root]!;
  const at = corners(root.lo, root.hi, inst.objectToWorld)
    .map((p: V3) => pointIn(d, { box: full, crop: full }, p))
    .filter((p) => p !== null);
  if (at.length < 8) return full;
  const [x0, x1] = [Math.min(...at.map((p) => p[0])), Math.max(...at.map((p) => p[0]))];
  const [y0, y1] = [Math.min(...at.map((p) => p[1])), Math.max(...at.map((p) => p[1]))];
  const side = Math.min(w, h, Math.max(x1 - x0, y1 - y0) * 1.12);
  const clamp = (v: number, most: number): number => Math.min(most, Math.max(0, v));
  return { x: clamp((x0 + x1 - side) / 2, w - side), y: clamp((y0 + y1 - side) / 2, h - side), w: side, h: side };
}

export const structure: Scene = {
  detail: "Both levels",
  scope: "ray",
  shot: () => ({ eye: [5, 6.4, 8.4], at: [-0.1, 0.55, 1.2], radius: 2.75 }),
  main(d) {
    const [left, right] = split(d);
    const own = instanceOf(d);
    const t = d.motion.get("zoom", 1);
    return { image: { box: left, crop: mixBox(whole(d.size), around(d, own), t) }, world: { view: new View(d.shot, right), plane: PLANE } };
  },
  side: () => ({}),
  paint(sheet, d, at) {
    const image = at.image!;
    const view = at.world!.view;
    const own = instanceOf(d);
    const inst = d.model.instances[own];
    imageFrame(sheet, image, "Bottom level", inst ? `${instanceName(d, own)}, seen from the eye` : "seen from the eye");
    const steps = stepsOf(d).filter((s) => shown(d, s));
    if (d.ray?.role === "camera") {
      sheet.clip(image.box, () => {
        for (const s of steps) if (s.kind === "box" && s.instance === own) outline(sheet, d, image, boxCorners(d, s.node, s.instance), boxStyle(d, s));
      });
    }
    pixelMark(sheet, d, image);
    title(sheet, view.box.x, d.area.y - 22, "Top level", `${d.model.instances.length} instances`, view.box.w);
    worldBase(sheet, d, at, "main");
    sheet.clip(view.box, () => {
      worldBoxes(sheet, d, view, (s) => s.instance < 0);
      worldRays(sheet, d, view, (r) => r === d.ray);
    });
    for (const s of steps) {
      const n = d.model.nodes[s.node];
      if (s.kind !== "box" || s.instance >= 0 || !n?.count || !s.hit) continue;
      const points = boxCorners(d, s.node, -1).map((p) => view.point(p));
      const top = points.reduce((a, b) => (b[1] < a[1] ? b : a));
      tag(sheet, top[0] - 10, top[1] - 6, instanceName(d, n.first), view.box);
    }
    notes(sheet, d, [
      { mark: "frame", tone: "blue", text: "top-level box" },
      { mark: "frame", tone: "teal", text: "bottom-level box" },
      { mark: "dash", tone: "muted", text: "missed, nothing below it tested", brief: "missed" },
    ]);
  },
  aside(sheet, d) {
    title(sheet, d.aside.x, d.aside.y, "Both levels", d.phone ? "" : "a cross is a miss, a dot was never tested", d.aside.w);
    twoLevels(sheet, d, { ...d.aside, y: d.aside.y + 24, h: d.aside.h - 24 });
  },
  step: (d, x, y, side) => (side ? treeStep(d, { ...d.aside, y: d.aside.y + 24, h: d.aside.h - 24 }, x, y) : null),
  rows(d) {
    const levels = stepsOf(d).filter((s) => s.kind === "box");
    const count = (top: boolean): string => {
      const own = levels.filter((s) => s.instance < 0 === top);
      return `${own.filter((s) => s.hit).length} of ${own.length} entered`;
    };
    return [...launchRows(d), { label: "top level", text: count(true) }, { label: "bottom level", text: count(false) }, ...testRows(d), ...hitRows(d)];
  },
  label: (d) => `Boxes of the acceleration structure around the picked pixel, ${testRows(d)[0]?.text ?? ""}`,
};
