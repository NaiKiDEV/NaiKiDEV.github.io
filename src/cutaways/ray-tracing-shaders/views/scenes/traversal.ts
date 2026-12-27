import { title } from "../../../shaders/draft.ts";
import type { V3 } from "../../../shaders/matrix.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { countsOf, crossing, type Step } from "../../trace.ts";
import { along } from "../../walk.ts";
import { hitRows, instanceName, launchRows, limitOf, shaderName, shown, sideSplit, split, stepsOf, testRows, whole, heat, type Draw, type Scene } from "../kit.ts";
import { imageFrame, notes, pixelMark, worldBase, worldBoxes, worldRays } from "../marks.ts";
import { treeStep, twoLevels } from "../tree.ts";
import { place, type Shot, View } from "../world.ts";

const LABEL = 92;

const listed = (d: Draw): readonly Step[] => stepsOf(d).filter((s) => s.kind === "box" || s.kind === "triangle" || s.kind === "report");

function reach(d: Draw): number {
  const r = d.ray;
  if (!r) return 10;
  const ts = [r.end?.hit ? r.end.t * 1.25 : 0];
  for (const s of listed(d)) {
    if (s.kind !== "box") ts.push(s.hit ? s.t : 0);
    else if (s.hit) ts.push(Math.min(12, crossing(d.model, r, s.node, s.instance)[1] * 1.06));
  }
  return Math.max(0.5, ...ts);
}

function nameOf(d: Draw, s: Step): string {
  const what = d.model.instances[s.instance]?.name;
  if (s.kind === "report") return `${what}, reported`;
  if (s.kind === "triangle") return `triangle ${s.primitive}`;
  if (s.instance >= 0) return `${what}, bottom`;
  const n = d.model.nodes[s.node];
  return s.node === 0 ? "root" : n?.count ? d.model.instances[n.first]!.name : "top level";
}

const rowOf = (b: Box, count: number): number => Math.min(32, b.h / count);

function rowBox(b: Box): Box {
  return { x: b.x, y: b.y + 4, w: b.w, h: b.h - 24 };
}

function chart(sheet: Sheet, d: Draw, box: Box): void {
  const r = d.ray;
  const steps = listed(d);
  if (!r || !steps.length) return;
  const b = rowBox(box);
  const most = reach(d);
  const label = d.phone ? 0 : LABEL;
  const x = (t: number): number => b.x + label + (Math.min(most, Math.max(0, t)) / most) * (b.w - label);
  const row = rowOf(b, steps.length);
  let edge: readonly [number, number] | null = null;
  steps.forEach((s, i) => {
    if (!shown(d, s)) return;
    const y = b.y + i * row;
    const mid = y + row / 2;
    const h = heat(d, s);
    const limit = x(s.limit);
    sheet.block({ x: x(r.tMin), y, w: limit - x(r.tMin), h: row }, "text", 0.05 + 0.09 * h);
    if (edge && edge[0] !== limit) sheet.line([[edge[0], edge[1]], [edge[0], y], [limit, y]], { tone: "cyan", width: 1.5 });
    if (s.limit < r.tMax) sheet.line([[limit, y], [limit, y + row]], { tone: "cyan", width: 1.5 });
    edge = [limit, y + row];
    if (label && row >= 11) sheet.text(nameOf(d, s), b.x, mid + 4, { tone: s.hit ? "text" : "muted" });
    if (s.kind === "box") {
      const [near, far] = crossing(d.model, r, s.node, s.instance);
      const tone = s.instance < 0 ? "blue" : "teal";
      if (near <= far && far >= r.tMin) {
        const bar = { x: x(near), y: mid - Math.min(4, row * 0.3), w: Math.max(2, x(far) - x(near)), h: Math.min(8, row * 0.6) };
        if (s.hit) sheet.block(bar, tone, 0.9);
        else sheet.hatch(bar, "muted", 0.8, 3);
      } else sheet.cross(x(0) + 6, mid, Math.min(3, row * 0.3), { tone: "muted", width: 1.1 });
      return;
    }
    if (s.hit) sheet.dot(x(s.t), mid, Math.min(4, row * 0.42), "sand");
    else if (s.t > 0 && s.t <= most) sheet.cross(x(s.t), mid, Math.min(3, row * 0.3), { tone: "coral", width: 1.2 });
  });
  const base = b.y + b.h + 4;
  sheet.line([[x(0), base], [b.x + b.w, base]], { tone: "line-strong" });
  const every = most > 6 ? 2 : most > 2.5 ? 1 : 0.5;
  for (let t = 0; t <= most; t += every) {
    sheet.line([[x(t), base], [x(t), base + 4]], { tone: "line-strong" });
    sheet.text(String(t), x(t), base + 15, { tone: "muted", align: t ? "center" : "left", mono: true });
  }
}

function closeUp(d: Draw): Shot {
  const end = d.ray?.end;
  const inst = d.model.instances[end?.hit ? end.instance : 4]!;
  const blas = d.model.blases[inst.blas]!;
  const flat = blas.primitives < 3 && blas.kind === "triangles";
  const at: V3 = flat && d.ray && end?.hit ? along(d.ray, end.t) : place(inst.objectToWorld, [0, 0, 0]);
  return { eye: [at[0] + 3.4, at[1] + 1.7, at[2] + 2.6], at: [at[0] + 0.1, at[1] + 0.05, at[2] + 0.15], radius: 1.35 };
}

export const traversal: Scene = {
  detail: "Tree walk",
  scope: "ray",
  shot: closeUp,
  main(d) {
    const [left] = split(d, 0.46);
    return { world: { view: new View(d.shot, left), plane: 0 } };
  },
  side: (d) => ({ image: { box: sideSplit(d)[0], crop: whole(d.size) } }),
  paint(sheet, d, at) {
    const [left, right] = split(d, 0.46);
    const view = at.world!.view;
    const r = d.ray;
    const own = r?.end?.hit ? r.end.instance : 4;
    const custom = d.model.blases[d.model.instances[own]!.blas]!.kind === "boxes";
    title(sheet, left.x, d.area.y - 22, custom ? "Custom geometry" : "Triangles", `${instanceName(d, own)} and its box`, left.w);
    worldBase(sheet, d, at, "main", own === 0 ? [] : [own]);
    sheet.clip(view.box, () => {
      worldBoxes(sheet, d, view, (s) => s.instance === own && (custom || s.node === d.model.blases[d.model.instances[own]!.blas]!.root || heat(d, s) > 0));
      worldRays(sheet, d, view, (x) => x === r);
      if (!r) return;
      const root = stepsOf(d).find((s) => s.kind === "box" && s.instance === own);
      if (root && shown(d, root) && root.hit) {
        for (const t of crossing(d.model, r, root.node, own)) {
          if (t < r.tMin || t > (limitOf(d, r) ?? r.tMax)) continue;
          sheet.ring(...view.point(along(r, t)), 3.4, { tone: "teal", width: 1.4 });
        }
      }
      for (const s of stepsOf(d)) if (s.kind === "report" && s.instance === own && shown(d, s)) sheet.ring(...view.point(along(r, s.t)), 5, { tone: s.hit ? "sand" : "coral", width: 1.6 });
    });
    sheet.frame(view.box, { tone: "line" });
    title(sheet, right.x, d.area.y - 22, "Distance along the ray", d.phone ? "" : "one test per row, in order", right.w);
    chart(sheet, d, right);
    notes(sheet, d, [
      { mark: "fill", tone: "blue", text: "in a top-level box", brief: "top level" },
      { mark: "fill", tone: "teal", text: "bottom-level box", brief: "bottom level" },
      { mark: "dot", tone: "sand", text: "hit" },
      { mark: "line", tone: "cyan", text: "end of the interval", brief: "interval end" },
    ]);
  },
  aside(sheet, d, at) {
    const [, right] = sideSplit(d);
    imageFrame(sheet, at.image!, "Traced image");
    pixelMark(sheet, d, at.image!);
    title(sheet, right.x, d.aside.y, "Tree walk", "", right.w);
    twoLevels(sheet, d, right);
  },
  step(d, x, y, side) {
    if (side) return treeStep(d, sideSplit(d)[1], x, y);
    const b = rowBox(split(d, 0.46)[1]);
    const steps = listed(d);
    if (!steps.length || x < b.x || x > b.x + b.w || y < b.y) return null;
    return steps[Math.floor((y - b.y) / rowOf(b, steps.length))]?.index ?? null;
  },
  rows(d) {
    const calls = d.log && d.ray ? [...countsOf(d.log, d.ray).calls] : [];
    return [...launchRows(d), ...testRows(d), ...calls.map(([id, n]) => ({ label: shaderName(id), text: n === 1 ? "1 call" : `${n} calls` })), ...hitRows(d)];
  },
  label: (d) => `Tests along the ray in the order traversal made them, ${testRows(d)[0]?.text ?? ""}`,
};
