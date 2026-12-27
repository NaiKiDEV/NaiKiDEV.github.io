import { easeInOut } from "../../../shaders/motion.ts";
import { chain, scaling } from "../../../shaders/matrix.ts";
import { ink } from "../../../shaders/palette.ts";
import type { Space } from "../../../shaders/pictures.ts";
import type { Box } from "../../../shaders/sheet.ts";
import { placeIn, spaceIn } from "../../spaces.ts";
import { depthOnly, drawImage, markVertex, scissor, whole, type Draw, type Scene } from "../kit.ts";
import { caption } from "../marks.ts";
import { clipOf } from "../read.ts";
import { readRecord } from "../records.ts";

const ROW = 56;

function screen(d: Draw): { box: Box; space: Space } {
  const h = d.canvas.h - ROW;
  const w = d.canvas.w;
  const ratio = d.values.width / d.values.height;
  const wide = Math.max(w, h * ratio);
  const box = { x: (w - wide) / 2, y: (h - wide / ratio) / 2 + 6, w: wide, h: wide / ratio };
  return { box, space: spaceIn("screen", d.values, box, d.canvas, d.bounds) };
}

function cells(d: Draw): readonly Box[] {
  const n = d.scene.instances;
  const w = d.canvas.w / n;
  return Array.from({ length: n }, (_, i) => ({ x: i * w, y: d.canvas.h - 34, w, h: 20 }));
}

function records(d: Draw, i: number): ReturnType<typeof readRecord> {
  return d.records ? readRecord(d.records.spec, d.records.data, i) : {};
}

export const instancesScene: Scene = {
  enter(m) {
    m.go("spread", 1, 1500, { from: 0, delay: 500, ease: easeInOut });
  },
  frame(pass, d) {
    const { box, space } = screen(d);
    const t = d.motion.get("spread", 1);
    const all = d.surface.pixels(whole(d));
    const area = { x: 0, y: 0, w: d.canvas.w, h: d.canvas.h - ROW };
    scissor(pass, d, area);
    if (t >= 1) {
      drawImage(pass, d, box);
      depthOnly(pass, d, space);
    } else {
      const mean = 0.155;
      const from: Space = { matrix: chain(space.matrix, d.values.viewProj, d.values.model, scaling(mean)), origin: "object" };
      const look = { from, to: space, t };
      d.tools!.pictures.draw(pass, "fill", all, { ...look, color: ink("text"), width: 1, value: d.slot("tint"), scheme: "paint" }, true);
      d.tools!.pictures.draw(pass, "edges", all, { ...look, color: ink("bg", 0.8), back: [0, 0, 0, 0], width: d.surface.dpr, nudge: 0.002 }, true);
    }
    if (d.vertex >= 0) {
      const first = Math.floor(d.vertex / d.vertices) * (d.vertices / 3);
      d.tools!.pictures.draw(pass, "edges", all, { from: space, color: ink("cyan", t >= 1 ? 1 : 0), back: [0, 0, 0, 0], width: 1.6 * d.surface.dpr, range: [first, first + d.vertices / 3], cull: d.scene.cull, nudge: 0.0015 }, true);
      if (t >= 1) markVertex(pass, d, space);
    }
    scissor(pass, d, null);
  },
  paint(sheet, d) {
    const n = d.scene.instances;
    const list = cells(d);
    const copy = d.vertex < 0 ? -1 : Math.floor(d.vertex / d.vertices);
    caption(sheet, 0, 12, "One draw call", `${n} instances of ${d.vertices} vertices`);
    const lit = d.focus.has("vx:records") || d.focus.has("vx:in:instance");
    const y = list[0]!.y;
    sheet.text(d.phone ? "instances, one record each" : "instances, one record of 32 bytes each", 0, y - 8, { tone: lit ? "cyan" : "muted" });
    list.forEach((b, i) => {
      const r = records(d, i);
      const tint = r.tint;
      const size = Math.min(b.w - 4, 18) * ((r.scale?.[0] ?? 0.19) / 0.19);
      if (tint) sheet.paint(`rgb(${tint.slice(0, 3).map((v) => Math.round(v * 255)).join(" ")})`, { x: b.x + (b.w - size) / 2, y: b.y + (b.h - size) / 2, w: size, h: size });
      if (!d.phone || i % 4 === 0) sheet.text(String(i), b.x + b.w / 2, b.y + 32, { mono: true, tone: i === copy ? "cyan" : "muted", align: "center" });
    });
    sheet.line([[0, y - 1], [d.canvas.w, y - 1]], { tone: "line" });
    const b = list[copy];
    if (!b) return;
    sheet.frame({ x: b.x + 1, y: b.y, w: b.w - 2, h: b.h }, { tone: "cyan", width: 1.5 });
    if (!d.live || d.motion.get("spread", 1) < 1) return;
    let bottom: readonly number[] = [0, -Infinity];
    for (let i = copy * d.vertices; i < (copy + 1) * d.vertices; i++) {
      const p = placeIn(screen(d).space, d.canvas, [], clipOf(d.read!, i));
      if (p[1] > bottom[1]!) bottom = p;
    }
    sheet.line([[b.x + b.w / 2, b.y], [bottom[0]!, bottom[1]! + 4]], { tone: "cyan", alpha: 0.8 });
    sheet.dot(bottom[0]!, bottom[1]! + 4, 2, "cyan");
  },
  panels: (d) => [{ box: { x: 0, y: 0, w: d.canvas.w, h: d.canvas.h - ROW }, space: screen(d).space }],
  hit(d, x, y) {
    if (y < d.canvas.h - ROW) return -1;
    const i = Math.min(d.scene.instances - 1, Math.floor((x / d.canvas.w) * d.scene.instances));
    return i * d.vertices + Math.max(0, d.vertex) % d.vertices;
  },
};
