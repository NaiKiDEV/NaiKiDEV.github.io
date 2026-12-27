import { rules, title } from "../../../shaders/draft.ts";
import { css } from "../../../shaders/palette.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { onPlane } from "../../trace.ts";
import { PLANE, fixed, flagRows, instanceName, launchRows, rayRows, sideSplit, split, whole, type Draw, type Flat, type Scene } from "../kit.ts";
import { imageFrame, notes, pixelMark, worldBase, worldRays } from "../marks.ts";
import { View, stretch } from "../world.ts";

const FAN = 8;
const NEAR = 9;

function fan(sheet: Sheet, d: Draw, view: View): void {
  if (!d.survey) return;
  const grow = d.motion.get("fan", 1);
  for (let j = 0; j < FAN; j++) {
    for (let i = 0; i < FAN; i++) {
      const [u, v] = [(i + 0.5) / FAN, (j + 0.5) / FAN];
      const { reach } = d.survey.cost(Math.floor(u * d.size[0]), Math.floor(v * d.size[1]));
      const a = onPlane(d.rig, u, v, PLANE);
      const length = Math.hypot(...a.map((p, k) => p - d.rig.eye[k]!)) / PLANE;
      const far = (reach < 0 ? 9 : reach) / length;
      const end = onPlane(d.rig, u, v, PLANE + (far - PLANE) * grow);
      stretch(sheet, view, d.rig.eye, a, { tone: "text", alpha: 0.16 });
      stretch(sheet, view, a, end, { tone: "text", alpha: reach < 0 ? 0.13 : 0.34 });
      const [x, y] = view.point(a);
      sheet.dot(x, y, 1.1, "text", 0.8);
      if (reach >= 0 && grow === 1) sheet.dot(...view.point(end), 1.7, "sand");
    }
  }
}

function loupe(d: Draw): Flat {
  const [box] = sideSplit(d);
  const half = NEAR >> 1;
  return { box, crop: { x: d.launch[0] - half, y: d.launch[1] - half, w: NEAR, h: NEAR }, sharp: true };
}

function axes(sheet: Sheet, d: Draw, b: Box): void {
  title(sheet, b.x, b.y - 8, "Direction from the index", "", b.w);
  (["x", "y"] as const).forEach((name, i) => {
    const y = b.y + 30 + i * 30;
    const from = b.x + 14;
    const w = b.w - 58;
    const t = (d.launch[i]! + 0.5) / d.size[i]!;
    sheet.text(name, b.x, y + 4, { tone: "muted" });
    sheet.line([[from, y], [from + w, y]], { tone: "line-strong" });
    for (let k = 0; k <= 8; k++) sheet.line([[from + (k / 8) * w, y], [from + (k / 8) * w, y + (k % 4 ? 3 : 6)]], { tone: "line-strong" });
    sheet.dot(from + t * w, y, 3.4, "cyan");
    sheet.text(fixed(t * 2 - 1, 2), b.x + b.w, y + 4, { align: "right", mono: true });
  });
}

export const raygen: Scene = {
  detail: "Picked invocation",
  scope: "all",
  surveys: true,
  shot: () => ({ eye: [5.4, 6.2, 9.8], at: [0.3, 0.9, 1.9], radius: 3.2 }),
  main(d) {
    const [left, right] = split(d);
    return { image: { box: left, crop: whole(d.size) }, world: { view: new View(d.shot, right), plane: PLANE } };
  },
  side: (d) => ({ image: loupe(d) }),
  paint(sheet, d, at) {
    const image = at.image!;
    const view = at.world!.view;
    imageFrame(sheet, image, "Launch grid", `${d.size[0]} x ${d.size[1]} x 1 invocations`);
    rules(sheet, image.box, FAN, FAN, "bg", 0.55);
    pixelMark(sheet, d, image);
    title(sheet, view.box.x, d.area.y - 22, "Camera rays", `${FAN * FAN} of ${(d.size[0] * d.size[1]).toLocaleString("en-US")}`, view.box.w);
    worldBase(sheet, d, at, "main");
    sheet.clip(view.box, () => {
      fan(sheet, d, view);
      worldRays(sheet, d, view);
    });
    notes(sheet, d, [
      { mark: "line", tone: "cyan", text: "picked camera ray" },
      { mark: "dash", tone: "accent", text: "its shadow ray" },
      { mark: "dot", tone: "sand", text: "first hit" },
    ]);
  },
  aside(sheet, d, at) {
    const image = at.image!;
    const [, right] = sideSplit(d);
    imageFrame(sheet, image, "Launch index", `${d.launch[0]}, ${d.launch[1]}`);
    rules(sheet, image.box, NEAR, NEAR, "bg", 0.7);
    const own = { x: image.box.x + ((NEAR >> 1) / NEAR) * image.box.w, y: image.box.y + ((NEAR >> 1) / NEAR) * image.box.h, w: image.box.w / NEAR, h: image.box.h / NEAR };
    sheet.frame(own, { tone: "bg", width: 4, alpha: 0.75 });
    sheet.frame(own, { tone: "cyan", width: 2 });
    title(sheet, right.x, d.aside.y, "Traces it makes", "", right.w);
    const rays = d.log?.rays ?? [];
    const row = Math.min(38, (right.h - 34) / Math.max(3, rays.length + 1));
    rays.forEach((r, i) => {
      const y = right.y + i * row;
      const e = r.end;
      const lines = [`${i + 1} ${r.role}`, e?.hit ? `${instanceName(d, e.instance)} at ${e.t.toFixed(2)}` : "no hit"];
      sheet.text(lines[0]!, right.x, y + 15, { tone: r === d.ray ? "text" : "muted" });
      sheet.text(lines[1]!, right.x + right.w * 0.42, y + 15, { tone: "muted" });
      const line = sheet.crisp(y + row - 4);
      sheet.line([[right.x, line], [right.x + right.w, line]], { tone: "line" });
      if (!r.payload || r.role === "shadow") sheet.text(r.payload?.missed ? "lit" : "dark", right.x + right.w, y + 15, { align: "right", tone: "accent" });
      else {
        const b = { x: right.x + right.w - 22, y: y + 5, w: 22, h: 13 };
        sheet.paint(css(r.payload.color), b);
        sheet.frame(b, { tone: "line-strong" });
      }
    });
    const y = right.y + rays.length * row + 4;
    sheet.text("written", right.x, y + 15, { tone: "text" });
    sheet.text("textureStore", right.x + right.w * 0.42, y + 15, { tone: "muted", mono: true });
    const b = { x: right.x + right.w - 22, y: y + 5, w: 22, h: 13 };
    if (d.color) sheet.paint(css(d.color), b);
    sheet.frame(b, { tone: "cyan", width: 1.5 });
    if (right.y + right.h - y > 110) axes(sheet, d, { ...right, y: y + 44, h: 70 });
  },
  rows: (d) => [...launchRows(d), { label: "launch size", text: `${d.size[0]}, ${d.size[1]}` }, ...rayRows(d), ...flagRows(d), { label: "ray type", text: `${d.ray?.contribution ?? ""}` }, { label: "miss index", text: `${d.ray?.miss ?? ""}` }],
  label: (d) => `Launch grid of ${d.size[0]} by ${d.size[1]} invocations and the camera rays they trace`,
};

