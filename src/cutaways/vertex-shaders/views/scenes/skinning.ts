import { CLOCK, easeInOut } from "../../../shaders/motion.ts";
import type { V3, V4 } from "../../../shaders/matrix.ts";
import { chain, transform } from "../../../shaders/matrix.ts";
import { ink, rgb } from "../../../shaders/palette.ts";
import type { Space } from "../../../shaders/pictures.ts";
import type { Box } from "../../../shaders/sheet.ts";
import { spaceIn, type Look } from "../../spaces.ts";
import { JOINT_TONES } from "../bones.ts";
import { markVertex, scissor, tintOnce, whole, type Draw, type Scene } from "../kit.ts";
import { caption } from "../marks.ts";
import { readRecord } from "../records.ts";

const SPOTS: readonly V3[] = [[0, -0.95, 0], [0, -0.12, 0], [0, 0.4, 0], [0, 0.85, 0]];
const LYING: Look = { yaw: 0.25, pitch: 0.2, up: [-1, 0, 0] };
const REACH = 0.72;
const BENT = 1.25;

function area(d: Draw): Box {
  const left = d.phone ? 0 : 150;
  return { x: left, y: d.phone ? 56 : 10, w: d.canvas.w - left - 8, h: d.canvas.h - (d.phone ? 58 : 20) };
}

function spaces(d: Draw): { rest: Space; moved: Space } {
  const corners: V4[] = [];
  for (const x of [-REACH, REACH]) for (const y of [-0.95, 0.85]) for (const z of [-0.2, 0.2]) corners.push(transform(d.values.viewProj, [x, y, z, 1]));
  const moved = spaceIn("world", d.values, area(d), d.canvas, d.bounds, { look: LYING, around: corners });
  return { rest: { matrix: chain(moved.matrix, d.values.viewProj), origin: "object" }, moved };
}

function tints(d: Draw): Float32Array {
  const out = new Float32Array(d.vertices * 4);
  const tones = JOINT_TONES.map(rgb);
  for (let i = 0; i < d.vertices; i++) {
    const r = readRecord(d.records!.spec, d.records!.data, i);
    r.weights?.forEach((w, k) => {
      const c = tones[r.joints?.[k] ?? 0]!;
      for (let n = 0; n < 3; n++) out[i * 4 + n]! += c[n]! * w;
    });
    out[i * 4 + 3] = 1;
  }
  return out;
}

export const skinningScene: Scene = {
  enter(m) {
    m.go(CLOCK, BENT, 2200, { from: 0, delay: 400, ease: easeInOut });
  },
  frame(pass, d) {
    const { rest, moved } = spaces(d);
    const box = d.surface.pixels(whole(d));
    const p = d.tools!.pictures;
    scissor(pass, d, null);
    p.draw(pass, "edges", box, { from: rest, color: ink("text", 0.13), width: 0.8 * d.surface.dpr });
    if (d.records) {
      tintOnce(d, d.records.data, () => tints(d));
      p.draw(pass, "shade", box, { from: moved, color: ink("text", 0.62), width: 1, value: d.slot("normal"), scheme: "tint", light: [-0.8, 0.2, 0.7] }, true);
    }
    p.draw(pass, "edges", box, { from: moved, color: ink("bg", 0.5), back: [0, 0, 0, 0], width: 0.8 * d.surface.dpr, nudge: 0.004 }, true);
    if (d.groups) d.tools!.bones.draw(pass, d.groups, box, moved.matrix, d.values.viewProj, SPOTS, d.vertex, d.surface.dpr);
    markVertex(pass, d, moved, { size: 4 });
  },
  paint(sheet, d) {
    caption(sheet, 0, 12, "Tube and its three joints", d.phone ? "" : "colour is weight");
    const r = d.records && d.vertex >= 0 ? readRecord(d.records.spec, d.records.data, d.vertex % d.vertices) : {};
    const lit = d.focus.has("vx:records");
    JOINT_TONES.forEach((tone, j) => {
      const k = r.joints?.findIndex((x, i) => x === j && (r.weights?.[i] ?? 0) > 0) ?? -1;
      const w = k < 0 ? 0 : r.weights![k]!;
      const x = d.phone ? j * 118 : 0;
      const y = d.phone ? 34 : 62 + j * 34;
      const wide = d.phone ? 44 : 116;
      sheet.text(`joint ${j}`, x, y, { tone: lit ? "cyan" : "text" });
      sheet.text(w.toFixed(3), x + (d.phone ? 100 : wide), y, { mono: true, tone: w > 0 ? "text" : "muted", align: "right" });
      const bar = { x, y: y + 6, w: d.phone ? 100 : wide, h: 5 };
      sheet.frame(bar, { tone: "line-strong" });
      if (w > 0) sheet.block({ ...bar, w: bar.w * w }, tone);
    });
    if (d.phone) return;
    const y = d.canvas.h - 40;
    sheet.ring(6, y - 4, 4, { tone: "text", width: 1.5 });
    sheet.text("one joint alone", 18, y, { tone: "text", alpha: 0.85 });
    sheet.dot(6, y + 14, 3.5, "cyan");
    sheet.text("blended by weight", 18, y + 18, { tone: "text", alpha: 0.85 });
  },
  panels: (d) => [{ box: whole(d), space: spaces(d).moved }],
};
