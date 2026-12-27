import { title } from "../../../shaders/draft.ts";
import { hex, type Tone } from "../../../shaders/palette.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { barsOf, laneOf, spread } from "../../layout.ts";
import { WORKGROUP } from "../../scene.ts";
import { workOf, type Survey } from "../../survey.ts";
import { ROLE_TONE, hitRows, launchRows, shown, sideSplit, split, testRows, whole, type Draw, type Scene } from "../kit.ts";
import { imageFrame, notes, pixelMark } from "../marks.ts";

const layer = { survey: null as Survey | null, size: 0, canvas: null as HTMLCanvasElement | null };

function halftone(sheet: Sheet, survey: Survey, b: Box): void {
  const size = Math.round(b.w * sheet.dpr);
  if (layer.survey !== survey || layer.size !== size || !layer.canvas) {
    layer.canvas ??= document.createElement("canvas");
    layer.canvas.width = layer.canvas.height = size;
    layer.survey = survey;
    layer.size = size;
    const c = layer.canvas.getContext("2d")!;
    const pitch = size / survey.across;
    c.fillStyle = hex("sand");
    c.beginPath();
    for (let g = 0; g < survey.mean.length; g++) {
      const r = Math.sqrt(survey.mean[g]! / survey.peak) * pitch * 0.6;
      const x = ((g % survey.across) + 0.5) * pitch;
      const y = (Math.floor(g / survey.across) + 0.5) * pitch;
      c.moveTo(x + r, y);
      c.arc(x, y, r, 0, Math.PI * 2);
    }
    c.fill();
  }
  sheet.ctx.drawImage(layer.canvas, b.x, b.y, b.w, b.h);
}

const groupOf = (d: Draw): readonly [number, number] => [Math.floor(d.launch[0] / WORKGROUP), Math.floor(d.launch[1] / WORKGROUP)];

function lanesOf(d: Draw): number[] {
  if (!d.survey) return [];
  const [gx, gy] = groupOf(d);
  return Array.from({ length: WORKGROUP * WORKGROUP }, (_, i) => workOf(d.survey!.cost(gx * WORKGROUP + (i % WORKGROUP), gy * WORKGROUP + Math.floor(i / WORKGROUP))));
}

function group(sheet: Sheet, d: Draw, b: Box): void {
  const work = lanesOf(d);
  const { most, mean, idle } = spread(work);
  const own = (d.launch[1] % WORKGROUP) * WORKGROUP + (d.launch[0] % WORKGROUP);
  const side = d.phone ? 0 : Math.min(b.h * 0.5, b.w * 0.56);
  if (side) {
    const pitch = side / WORKGROUP;
    sheet.frame({ x: b.x, y: b.y, w: side, h: side }, { tone: "cyan", width: 1.75 });
    work.forEach((w, i) => {
      const x = b.x + ((i % WORKGROUP) + 0.5) * pitch;
      const y = b.y + (Math.floor(i / WORKGROUP) + 0.5) * pitch;
      sheet.dot(x, y, Math.sqrt(w / Math.max(most, d.survey?.peak ?? 1)) * pitch * 0.56, "sand");
      if (i === own) sheet.frame({ x: x - pitch / 2, y: y - pitch / 2, w: pitch, h: pitch }, { tone: "cyan", width: 1.75 });
    });
    const x = b.x + side + 18;
    const lines: readonly (readonly [string, string])[] = [
      ["longest", String(most)],
      ["mean", mean.toFixed(1)],
      ["idle", `${Math.round(idle * 100)}%`],
      ["picked", String(work[own] ?? 0)],
    ];
    lines.forEach(([name, value], i) => {
      const y = b.y + 14 + i * 20;
      sheet.text(name, x, y, { tone: "muted" });
      sheet.text(value, b.x + b.w, y, { align: "right", mono: true });
      const line = sheet.crisp(y + 6);
      sheet.line([[x, line], [b.x + b.w, line]], { tone: "line" });
    });
  }
  const top = b.y + (side ? side + 32 : 6);
  if (side) title(sheet, b.x, top - 22, "Finishing together", "if all 64 run in step", b.w);
  const h = b.y + b.h - top - 14;
  const wide = b.w / work.length;
  const base = top + h;
  sheet.hatch({ x: b.x, y: top, w: b.w, h }, "muted", 0.35, 5);
  work.forEach((w, i) => {
    const tall = (w / Math.max(1, most)) * h;
    sheet.block({ x: b.x + i * wide, y: top, w: wide, h: tall }, "bg");
    sheet.block({ x: b.x + i * wide + 0.4, y: top, w: Math.max(1, wide - 0.8), h: tall }, i === own ? "cyan" : "sand", i === own ? 1 : 0.85);
  });
  sheet.line([[b.x, base], [b.x + b.w, base]], { tone: "text", width: 1.2 });
  sheet.text("invocation 0", b.x, base + 13, { tone: "muted" });
  sheet.text("63", b.x + b.w, base + 13, { tone: "muted", align: "right" });
}

const LABEL = 62;

function strips(sheet: Sheet, d: Draw, b: Box): void {
  const log = d.log;
  if (!log) return;
  const row = d.phone ? 20 : 27;
  const from = b.x + LABEL;
  const x = (t: number): number => from + (t / log.total) * (b.w - LABEL);
  const top = b.y + 4;
  const below = top + row * 3 + (d.phone ? 30 : 46);
  title(sheet, b.x, below - 26, "Ray query", d.phone ? "" : "one shader steps it", b.w);
  for (const y of [top, top + row, top + row * 2, below]) sheet.line([[b.x, sheet.crisp(y + row - 2)], [b.x + b.w, sheet.crisp(y + row - 2)]], { tone: "line" });
  const block = (start: number, end: number, y: number, tone: Tone, alpha: number): void => sheet.block({ x: x(start), y: y + 2, w: Math.max(1.5, x(end) - x(start) - 0.6), h: row - 6 }, tone, alpha);
  for (const s of log.steps) {
    if (!shown(d, s) || s.kind === "start" || s.kind === "end" || laneOf(s) !== 1) continue;
    const [start, end] = [log.starts[s.index]!, log.starts[s.index + 1] ?? log.total];
    for (const y of [top + row, below]) block(start, end, y, "blue", s.hit ? 0.75 : 0.3);
  }
  for (const bar of barsOf(log)) {
    const s = log.steps[bar.step]!;
    if (!shown(d, s) || bar.lane === 1) continue;
    const caller = bar.lane === 0;
    block(bar.from, bar.to, caller ? top : top + row * 2, caller ? "text" : "sand", caller ? 0.7 : 0.95);
    block(bar.from, bar.to, below, "text", 0.7);
    if (s.kind !== "start") continue;
    const at = x(bar.to);
    for (const k of [-1.5, 1.5]) sheet.line([[at + k, top - 2], [at + k, top + row * 3]], { tone: ROLE_TONE[log.rays[s.ray]!.role], width: 1.2 });
  }
  sheet.frame({ x: from - 2, y: below, w: b.w - LABEL + 2, h: row - 2 }, { tone: "text", alpha: 0.7 });
  ["caller", "traversal", "shaders"].forEach((text, i) => sheet.text(text, b.x, top + row * i + row / 2 + 3, { tone: "muted" }));
  sheet.text("caller", b.x, below + row / 2 + 3, { tone: "muted" });
}

export const query: Scene = {
  detail: "Pipeline and query",
  scope: "all",
  surveys: true,
  shot: () => ({ eye: [6.4, 5.8, 7.4], at: [-0.1, 0.5, 1.4], radius: 3.1 }),
  main: () => ({}),
  side: (d) => ({ image: { box: sideSplit(d)[0], crop: whole(d.size) } }),
  paint(sheet, d) {
    const [left, right] = split(d);
    const [gx, gy] = groupOf(d);
    title(sheet, left.x, d.area.y - 22, "Traversal work", "a dot per 8 x 8 workgroup", left.w);
    sheet.frame(left, { tone: "line-strong" });
    title(sheet, right.x, d.area.y - 22, "Workgroup", `${gx}, ${gy}, steps per invocation`, right.w);
    if (!d.survey) return;
    halftone(sheet, d.survey, left);
    const pitch = left.w / d.survey.across;
    const own = { x: left.x + gx * pitch - 1, y: left.y + gy * pitch - 1, w: pitch + 2, h: pitch + 2 };
    sheet.frame(own, { tone: "bg", width: 5 });
    sheet.frame(own, { tone: "cyan", width: 2 });
    if (!d.phone) for (const [a, b] of [[own.y, right.y], [own.y + own.h, right.y + Math.min(right.h * 0.5, right.w * 0.56)]] as const) sheet.line([[own.x + own.w, a], [right.x, b]], { tone: "cyan", alpha: 0.35 });
    group(sheet, d, right);
    notes(sheet, d, [
      { mark: "dot", tone: "sand", text: "boxes, triangles and shader calls" },
      { mark: "hatch", tone: "muted", text: "waiting for the longest" },
    ]);
  },
  aside(sheet, d, at) {
    const [, right] = sideSplit(d);
    imageFrame(sheet, at.image!, "Traced image");
    pixelMark(sheet, d, at.image!);
    title(sheet, right.x, d.aside.y, "Ray tracing pipeline", "", right.w);
    strips(sheet, d, right);
  },
  pick(d, x, y) {
    const [left] = split(d);
    if (x < left.x || y < left.y || x >= left.x + left.w || y >= left.y + left.h) return null;
    return [(x - left.x) / left.w, (y - left.y) / left.h];
  },
  rows(d) {
    const { most, idle } = spread(lanesOf(d));
    return [...launchRows(d), { label: "workgroup", text: groupOf(d).join(", ") }, { label: "longest", text: `${most} steps` }, { label: "idle", text: `${Math.round(idle * 100)}% of the group` }, ...testRows(d), ...hitRows(d), { label: "whole image", text: d.ms === null ? "not measured" : `${d.ms.toFixed(3)} ms` }];
  },
  label: (d) => `Traversal work across the image, and the 64 invocations of workgroup ${groupOf(d).join(", ")}`,
};
