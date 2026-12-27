import type { Point } from "./layout.ts";
import type { Pen } from "./pen.ts";
import { rgba } from "./palette.ts";
import type { Shot } from "./shot.ts";
import { megabytes } from "./words.ts";

function room(labels: readonly { x: number; w: number }[], x: number, w: number): boolean {
  return labels.every((l) => x + w + 7 < l.x || x > l.x + l.w + 7);
}

function drawContext(pen: Pen, shot: Shot): void {
  const { colors, ctx } = pen;
  const { inputs, narrow } = shot.layout;
  const { scene } = shot;
  const focused = shot.litFiles.size > 0;
  const sent = new Map<string, Point[]>();
  const add = (id: string, p: Point): void => {
    const list = sent.get(id);
    if (list) list.push(p);
    else sent.set(id, [p]);
  };
  scene.marks.forEach((m, i) => {
    const p = inputs.marks[i];
    const f = scene.files[m.file];
    if (!p || !f) return;
    const shape = m.kind === "mb" ? "mb" : "tick";
    const quiet = focused && !shot.litFiles.has(m.file);
    add(`${f.changed ? "changed" : f.sent ? "sent" : "out"} ${shape} ${quiet ? "quiet" : ""}`, p);
  });
  for (const [id, points] of sent) {
    const [kind, shape, quiet] = id.split(" ");
    ctx.globalAlpha = quiet ? 0.3 : 1;
    const color = kind === "changed" ? colors.changed : kind === "sent" ? rgba(colors.text, 0.85) : rgba(colors.muted, 0.6);
    if (shape === "tick") {
      if (kind === "out") {
        for (const p of points) pen.frame({ x: p.x - 1.5, y: p.y - 4, w: 3, h: 7 }, color);
      } else pen.dots(points, "tick", 8, color);
    } else pen.dots(points, kind === "out" ? "ring" : "round", inputs.pitch, color);
  }
  ctx.globalAlpha = 1;
  scene.groups.forEach((g, i) => {
    const box = inputs.groups[i];
    if (!box) return;
    if (!g.sent) pen.line(box.x - 1, inputs.y + 6, box.x + box.w + 1, inputs.y + 6, rgba(colors.muted, 0.85));
    if (g.changed) {
      const at = g.marks.find((m) => scene.files[scene.marks[m]?.file ?? -1]?.changed);
      const p = at === undefined ? undefined : inputs.marks[at];
      if (p) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6.5, 0, Math.PI * 2);
        ctx.strokeStyle = colors.changed;
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.lineWidth = 1;
      }
    }
  });
  const total = scene.files.reduce((sum, f) => sum + f.size, 0);
  const size = `${megabytes(scene.plan.contextBytes)} of ${megabytes(total)}`;
  if (narrow) {
    const changed = scene.groups.filter((g) => g.changed).map((g) => g.changed);
    pen.sans(11);
    const w = changed.length ? 0 : 3 + pen.write("Context ", 0, inputs.y + 23, colors.muted);
    pen.mono(11);
    pen.write(changed.length ? `${changed.join(", ")} changed` : size, w, inputs.y + 23, changed.length ? colors.changed : colors.text, inputs.right - w);
    return;
  }
  pen.mono(11);
  const placed: { x: number; w: number }[] = [];
  const order = scene.groups.map((g, i) => ({ g, i })).sort((a, b) => Number(Boolean(b.g.changed)) - Number(Boolean(a.g.changed)) || b.g.bytes - a.g.bytes);
  for (const { g, i } of order) {
    const box = inputs.groups[i];
    if (!box) continue;
    const text = g.changed || g.name;
    const w = ctx.measureText(text).width;
    const x = Math.max(0, Math.min(box.x + box.w / 2 - w / 2, inputs.right - w));
    if (!room(placed, x, w) || (w > box.w + 60 && !g.changed)) continue;
    placed.push({ x, w });
    pen.write(text, x, inputs.y + 23, g.changed ? colors.changed : g.sent ? colors.text : colors.muted);
  }
  pen.sans(11);
  const w = 3 + pen.write("Build context ", 0, inputs.y + 37, colors.muted);
  pen.mono(11);
  pen.write(size, w, inputs.y + 37, colors.text);
}

function drawImages(pen: Pen, shot: Shot): void {
  const { colors, ctx } = pen;
  const { inputs, narrow, width } = shot.layout;
  const { images, mounts } = shot.scene;
  const { x, y } = inputs.images;
  const end = mounts.length && !inputs.stacked ? inputs.mounts.x - 16 : width;
  images.slice(0, 2).forEach((image, i) => {
    const cy = y + 9.5 + i * 13.5;
    const tone = image.moved ? colors.changed : colors.text;
    ctx.beginPath();
    ctx.arc(x + 4, cy - 3.5, 3.4, 0, Math.PI * 2);
    ctx.strokeStyle = tone;
    ctx.lineWidth = image.moved ? 1.5 : 1;
    ctx.stroke();
    ctx.lineWidth = 1;
    pen.mono(11);
    const short = image.name.split("/").slice(-2).join("/");
    const digest = image.digest.slice(7, 15);
    const wide = end - x - 14;
    const withDigest = !narrow && wide > ctx.measureText(`${short} ${digest}`).width;
    const w = pen.write(short, x + 13, cy, tone, wide);
    if (withDigest) pen.write(digest, x + 13 + w + 7, cy, image.moved ? colors.changed : colors.muted);
  });
  if (images.length && !narrow) {
    pen.sans(11);
    const title = images.length > 2 ? `Base images, ${images.length - 2} more` : images.length > 1 ? "Base images" : images[0]?.pinned ? "Base image, pinned" : "Base image";
    pen.write(title, x, y + 37, colors.muted, end - x);
  }
}

function drawMounts(pen: Pen, shot: Shot): void {
  const { colors } = pen;
  const { inputs, width, narrow } = shot.layout;
  const { mounts } = shot.scene;
  const first = mounts[0];
  if (!first) return;
  const { x, y } = inputs.mounts;
  const filled = first.warm || (shot.built && [...shot.scene.layers.values()].some((l) => l.mounts.includes(first.id) && l.fate === "made" && shot.t >= (shot.clock.beats.get(l.step)?.land ?? Infinity)));
  const n = Math.round(first.bytes / 1_000_000);
  const more = mounts.length > 1 ? `, ${mounts.length - 1} more` : "";
  const state = filled ? `${n} MB` : "empty";
  if (inputs.stacked) {
    const pitch = 4.2;
    const points = Array.from({ length: Math.min(n, 60) }, (_, k) => ({ x: width - 3 - (Math.floor(k / 2) + 0.5) * pitch, y: y + 4 + (k % 2) * pitch }));
    pen.dots(points, filled ? "round" : "ring", pitch, filled ? colors.mount : rgba(colors.mount, 0.5));
    pen.sans(11);
    const w = pen.write(`Cache mount${more} `, 0, y + 10, colors.muted);
    pen.mono(11);
    pen.write(`${first.id} ${state}`, w + 3, y + 10, colors.text, width - w - 20 - Math.ceil(Math.min(n, 60) / 2) * pitch);
    return;
  }
  if (narrow) return;
  const pitch = 5.5;
  const perRow = Math.max(8, Math.ceil(Math.min(n, 60) / 2));
  const points = Array.from({ length: Math.min(n, 60) }, (_, k) => ({ x: x + (Math.floor(k / 2) + 0.5) * pitch, y: y + 6 + (k % 2 ? 0.5 : -0.5) * pitch }));
  pen.frame({ x: x - 4, y: y - 2, w: perRow * pitch + 8, h: 16 }, rgba(colors.mount, 0.8), [3, 2]);
  pen.dots(points, filled ? "round" : "ring", pitch, filled ? colors.mount : rgba(colors.mount, 0.5));
  pen.mono(11);
  pen.write(`${first.id} ${state}`, x - 4, y + 24.5, colors.text, width - x + 4);
  pen.sans(11);
  pen.write(`Cache mount${more}`, x - 4, y + 37, colors.muted);
}

export function drawInputs(pen: Pen, shot: Shot): void {
  drawContext(pen, shot);
  drawImages(pen, shot);
  drawMounts(pen, shot);
}
