import { title } from "../../../shaders/draft.ts";
import { PLANE, hitRows, launchRows, shaderName, split, testRows, whole, type Scene } from "../kit.ts";
import { imageFrame, notes, pixelMark, worldBase, worldBoxes, worldRays } from "../marks.ts";
import { countsOf } from "../../trace.ts";
import { timeline, timelineStep } from "../timeline.ts";
import { View } from "../world.ts";

export const pipeline: Scene = {
  detail: "Shader calls",
  scope: "all",
  shot: () => ({ eye: [5.2, 6.6, 9.6], at: [0.1, 0.7, 2], radius: 3.15 }),
  main(d) {
    const [left, right] = split(d);
    return { image: { box: left, crop: whole(d.size) }, world: { view: new View(d.shot, right), plane: PLANE } };
  },
  side: () => ({}),
  paint(sheet, d, at) {
    const view = at.world!.view;
    imageFrame(sheet, at.image!, "Output", d.gpu ? `${d.size[0]} x ${d.size[1]}, one ray generation call each` : "drawn without WebGPU, at a lower resolution");
    pixelMark(sheet, d, at.image!);
    title(sheet, view.box.x, d.area.y - 22, "Scene", "from outside", view.box.w);
    worldBase(sheet, d, at, "main");
    sheet.clip(view.box, () => {
      worldBoxes(sheet, d, view, (s) => s.instance < 0 || d.focus.has("as:bottom"));
      worldRays(sheet, d, view);
    });
    notes(sheet, d, [
      { mark: "line", tone: "cyan", text: "camera ray", brief: "camera" },
      { mark: "dash", tone: "accent", text: "shadow ray", brief: "shadow" },
      { mark: "dash", tone: "violet", text: "reflection" },
      { mark: "frame", tone: "blue", text: "box entered", brief: "entered" },
      { mark: "dash", tone: "muted", text: "box missed", brief: "missed" },
    ]);
  },
  aside(sheet, d) {
    title(sheet, d.aside.x, d.aside.y, "Shader calls", "in traversal, tall for a box entered and low for a miss", d.aside.w);
    timeline(sheet, d, { ...d.aside, y: d.aside.y + 26, h: d.aside.h - 28 });
  },
  step: (d, x, y, side) => (side ? timelineStep(d, { ...d.aside, y: d.aside.y + 26, h: d.aside.h - 28 }, x, y) : null),
  rows(d) {
    const calls = d.log && d.ray ? [...countsOf(d.log, d.ray).calls] : [];
    return [...launchRows(d), ...testRows(d), ...calls.map(([id, n]) => ({ label: shaderName(id), text: n === 1 ? "1 call" : `${n} calls` })), ...hitRows(d)];
  },
  label: (d) => `Traced image, and the scene from outside with ${d.log?.rays.length ?? 0} rays for the picked pixel`,
};
