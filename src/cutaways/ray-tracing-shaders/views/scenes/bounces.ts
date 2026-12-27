import { title } from "../../../shaders/draft.ts";
import { css } from "../../../shaders/palette.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { looped, nested, type Frame } from "../../layout.ts";
import { shares } from "../../trace.ts";
import { PLANE, ROLE_TONE, flagRows, hitRows, launchRows, rayRows, shown, sideSplit, whole, type Draw, type Scene } from "../kit.ts";
import { imageFrame, notes, pixelMark, worldBase, worldRays } from "../marks.ts";
import { View } from "../world.ts";

const LEVEL = 17;

function stack(sheet: Sheet, d: Draw, b: Box, frames: readonly Frame[], levels: number): void {
  const total = Math.max(1, d.log?.total ?? 1);
  const at = (t: number): number => b.x + (t / total) * b.w;
  sheet.block({ x: b.x, y: b.y, w: b.w, h: LEVEL - 3 }, "text", 0.2);
  sheet.text("ray generation", b.x + 5, b.y + 11);
  for (const f of frames) {
    const r = d.log!.rays[f.ray]!;
    if (!shown(d, d.log!.steps[r.first]!)) continue;
    const box = { x: at(f.from), y: b.y + f.depth * LEVEL, w: Math.max(3, at(f.to) - at(f.from) - 1.5), h: LEVEL - 3 };
    sheet.block(box, ROLE_TONE[r.role], r === d.ray ? 0.5 : 0.22);
    sheet.frame(box, { tone: ROLE_TONE[r.role], width: r === d.ray ? 1.6 : 1 });
    const text = box.w > sheet.measure(`${f.ray + 1} ${r.role}`) + 8 ? `${f.ray + 1} ${r.role}` : String(f.ray + 1);
    if (box.w > 11) sheet.text(text, box.x + 4, box.y + 11);
  }
  for (let k = 1; k <= levels; k++) {
    const y = sheet.crisp(b.y + (k + 1) * LEVEL - 1.5);
    sheet.line([[b.x, y], [b.x + b.w, y]], { tone: "line" });
  }
}

function mixing(sheet: Sheet, d: Draw, b: Box): void {
  if (!d.log || !d.color) return;
  const { parts, sum } = shares(d.log);
  if (sum.some((v, k) => Math.abs(Math.min(1, v) - d.color![k]!) > 0.012)) return;
  title(sheet, b.x, b.y, "Pixel colour", d.phone ? "" : "light each hit adds", b.w);
  const cell = Math.min(44, (b.w - 60) / (parts.length + 1));
  let x = b.x;
  const y = b.y + 22;
  parts.forEach((p, i) => {
    const box = { x, y, w: cell, h: 22 };
    sheet.paint(css(p.color), box);
    sheet.frame(box, { tone: ROLE_TONE[d.log!.rays[p.ray]!.role], width: 1.4 });
    sheet.text(i < parts.length - 1 ? "+" : "=", x + cell + 9, y + 15, { align: "center", size: 13 });
    x += cell + 18;
  });
  const box = { x, y, w: cell, h: 22 };
  sheet.paint(css(d.color), box);
  sheet.frame(box, { tone: "text", width: 1.4 });
}

export const bounces: Scene = {
  detail: "Recursion",
  scope: "all",
  shot: () => ({ eye: [8.4, 4.4, 6.2], at: [0.3, 1.3, 1.75], radius: 2.15 }),
  main(d) {
    return { world: { view: new View(d.shot, d.area), plane: PLANE } };
  },
  side: (d) => ({ image: { box: sideSplit(d)[0], crop: whole(d.size) } }),
  paint(sheet, d, at) {
    const view = at.world!.view;
    title(sheet, d.area.x, d.area.y - 22, "Rays of the picked pixel", d.log ? `${d.log.rays.length} traces` : "", d.area.w);
    worldBase(sheet, d, at, "main");
    sheet.clip(view.box, () => worldRays(sheet, d, view, () => true, 5));
    notes(sheet, d, [
      { mark: "line", tone: "cyan", text: "camera ray" },
      { mark: "dash", tone: "accent", text: "shadow ray, toward the light" },
      { mark: "dash", tone: "violet", text: "reflection" },
    ]);
  },
  aside(sheet, d, at) {
    const [, right] = sideSplit(d);
    imageFrame(sheet, at.image!, "Traced image");
    pixelMark(sheet, d, at.image!);
    if (!d.log) return;
    const loop = looped(d.log);
    const deep = nested(d.log);
    const levels = Math.max(1, ...deep.map((f) => f.depth));
    title(sheet, right.x, d.aside.y, "Loop", "depth 1", right.w);
    stack(sheet, d, { ...right, y: right.y + 2 }, loop, 1);
    const y = right.y + 2 * LEVEL + 12;
    title(sheet, right.x, y, "Traced from hit shaders", d.phone ? "" : `depth ${levels}`, right.w);
    stack(sheet, d, { ...right, y: y + 22 }, deep, levels);
    const next = y + 22 + (levels + 1) * LEVEL + 10;
    if (next + 46 <= right.y + right.h) mixing(sheet, d, { ...right, y: next });
  },
  rows: (d) => [...launchRows(d), ...rayRows(d), ...flagRows(d).slice(0, 2), ...hitRows(d), { label: "payload", text: d.ray?.payload?.missed ? "missed" : d.ray?.payload && d.ray.role !== "shadow" ? `reflectance ${d.ray.payload.reflectance.toFixed(2)}` : "" }],
  label: (d) => `Rays traced for the picked pixel: ${d.log?.rays.map((r) => r.role).join(", ") ?? ""}`,
};
