import { easeInOut, easeOut, part } from "./clock.ts";
import { dotAt, type Point } from "./layout.ts";
import type { Pen } from "./pen.ts";
import { rgba } from "./palette.ts";
import { dim, isMade, lookAt, shapeOf, toneOf, type Shot } from "./shot.ts";
import type { Layer } from "./scene.ts";

function columnOf(shot: Shot, layer: Layer): { x: number; w: number; foot: number } {
  const c = shot.layout.columns.find((b) => b.stage === layer.stage);
  return c ? { x: c.x, w: c.w, foot: c.foot } : { x: 0, w: 0, foot: 0 };
}

function toRow(shot: Shot, layer: Layer, from: Point, side: number, depth: number): Point[] {
  const row = shot.layout.rows.get(layer.step);
  if (!row) return [];
  const { layout } = shot;
  const low = layout.ground + depth;
  if (layout.single) {
    const x = row.slot.x + row.slot.w + layout.gutter * side;
    return [from, { x: from.x, y: low }, { x, y: low }, { x, y: row.node.y }, { x: row.node.x - 6, y: row.node.y }];
  }
  const c = columnOf(shot, layer);
  if (row.slab.y + row.slab.h >= c.foot - 1) {
    return [from, { x: from.x, y: low }, { x: row.node.x, y: low }, { x: row.node.x, y: row.slab.y + row.slab.h + 1 }];
  }
  const x = c.x - layout.gutter * side;
  return [from, { x: from.x, y: low }, { x, y: low }, { x, y: row.node.y }, { x: row.node.x - 6, y: row.node.y }];
}

function drawCauses(pen: Pen, shot: Shot): void {
  const { scene, layout, clock } = shot;
  const progress = clock.cause ? easeOut(part(clock.cause, shot.t)) : 1;
  const color = pen.colors.changed;
  for (const layer of scene.layers.values()) {
    if (!layer.first) continue;
    let from: Point | null = null;
    const path = layer.changed[0];
    if (path !== undefined) {
      const file = scene.files.findIndex((f) => f.path === path);
      const p = layout.inputs.marks[scene.marks.findIndex((m) => m.file === file)];
      if (p) from = { x: p.x, y: p.y - 7 };
    } else if (layer.image) {
      const i = scene.images.findIndex((x) => x.name === layer.image && x.moved);
      if (i >= 0 && i < 2) from = { x: layout.inputs.images.x + 4, y: layout.inputs.images.y + i * 13.5 + 1 };
    }
    if (!from) continue;
    pen.ctx.globalAlpha = dim(shot, layer.step);
    pen.wire(toRow(shot, layer, from, 0.42, layout.channel - (layout.narrow ? 4 : 5)), color, progress, null, 1.3);
  }
  pen.ctx.globalAlpha = 1;
}

function drawMountWires(pen: Pen, shot: Shot): void {
  const { scene, layout } = shot;
  if (!scene.mounts.length) return;
  for (const layer of scene.layers.values()) {
    if (!layer.mounts.length) continue;
    const look = lookAt(shot, layer.step);
    if (!layout.single && !look.running && shot.pointed !== layer.step && !shot.lit?.has(layer.step)) continue;
    const row = layout.rows.get(layer.step);
    if (!row) continue;
    if (layout.narrow && !layout.inputs.stacked) continue;
    const from = { x: layout.inputs.mounts.x + (layout.narrow ? 0 : 6), y: layout.inputs.mounts.y - 3 };
    const low = layout.ground + layout.channel - (layout.narrow ? 7 : 10);
    const x = row.slab.x - (layout.narrow ? 4 : 9);
    const y = row.node.y + 7;
    const color = rgba(pen.colors.mount, look.running ? 1 : 0.75);
    pen.ctx.globalAlpha = dim(shot, layer.step);
    if (layout.single) {
      pen.wire([from, { x: from.x, y: low }, { x, y: low }, { x, y }, { x: row.slab.x - 1, y }], color, 1, [3, 2], look.running ? 1.6 : 1);
    } else pen.wire(toRow(shot, layer, from, 0.7, layout.channel - 10), color, 1, [3, 2], look.running ? 1.6 : 1);
  }
  pen.ctx.globalAlpha = 1;
}

function drawStageLinks(pen: Pen, shot: Shot): void {
  const { scene, layout } = shot;
  if (layout.single) return;
  const { colors, ctx } = pen;
  const leaving = new Map<number, number>();
  scene.columns.forEach((c, i) => {
    if (c.base < 0) return;
    const from = layout.columns[c.base];
    const to = layout.columns[i];
    if (!from || !to) return;
    const nth = leaving.get(c.base) ?? 0;
    leaving.set(c.base, nth + 1);
    const distance = i - c.base;
    const depth = layout.narrow ? 3 + Math.min(3, distance - 1) * 2.5 : 5 + Math.min(3, distance - 1) * 4;
    const x0 = from.x + from.w * 0.6 + nth * (layout.narrow ? 4 : 7);
    const x1 = to.x + to.w * 0.45;
    const y = from.foot + 1;
    const color = rgba(colors.text, c.needed ? 0.6 : 0.25);
    ctx.globalAlpha = shot.lit && !c.layers.some((l) => shot.lit?.has(l.step)) ? 0.4 : 1;
    pen.wire([{ x: x0, y }, { x: x0, y: y + depth }, { x: x1, y: y + depth }, { x: x1, y: y + 3 }], color, 1, c.needed ? null : [2, 2]);
    pen.head(x1, y - 0.5, 0, -1, color);
  });
  let lane = 0;
  for (const layer of scene.layers.values()) {
    const row = layout.rows.get(layer.step);
    if (!row || !layer.takes.length) continue;
    const look = lookAt(shot, layer.step);
    for (const take of layer.takes) {
      const source = layout.rows.get(take);
      const own = scene.layers.get(take);
      if (!source || !own) continue;
      const src = columnOf(shot, own);
      const dst = columnOf(shot, layer);
      const spread = layout.narrow ? 2 : 3.5;
      const top = layout.columns[0]!.top - (layout.narrow ? 2 : 4) - lane * spread;
      const x0 = src.x + src.w + layout.gutter * 0.35;
      const x1 = dst.x - layout.gutter * 0.3 - (lane % 3) * spread;
      const y0 = source.slab.y + source.slab.h / 2;
      const color = rgba(colors.copied, look.seen ? 0.9 : 0.5);
      ctx.globalAlpha = dim(shot, layer.step);
      const start = { x: source.slab.x + source.slab.w + 1, y: y0 };
      const end = { x: row.slot.x - 1, y: row.node.y };
      const next = layer.stage - own.stage === 1;
      const path = next ? [start, { x: x1, y: y0 }, { x: x1, y: end.y }, end] : [start, { x: x0, y: y0 }, { x: x0, y: top }, { x: x1, y: top }, { x: x1, y: end.y }, end];
      pen.wire(path, color, 1, look.running ? null : [4, 2], look.running ? 1.8 : 1.1);
      pen.head(row.slot.x, row.node.y, 1, 0, color);
      lane += 1;
    }
  }
  ctx.globalAlpha = 1;
}

export function drawWires(pen: Pen, shot: Shot): void {
  drawStageLinks(pen, shot);
  drawMountWires(pen, shot);
  drawCauses(pen, shot);
}

export function drawFlights(pen: Pen, shot: Shot): void {
  if (!shot.built) return;
  const { scene, layout, clock, t } = shot;
  const { pitch, perRow, single } = layout;
  for (const layer of scene.layers.values()) {
    const beat = clock.beats.get(layer.step);
    const row = layout.rows.get(layer.step);
    if (!beat || !row) continue;
    const tone = toneOf(shot, layer, pen.colors);
    const mb: Point[] = [];
    const ticks: Point[] = [];
    let moving: Point | null = null;
    if (beat.come && t > beat.come[0] && t < beat.come[1]) moving = { x: (row.slot.x - row.slab.x) * (1 - easeInOut(part(beat.come, t))), y: 0 };
    if (beat.keep && t > beat.keep[0] && t < beat.keep[1]) moving = { x: (row.slot.x - row.slab.x) * easeInOut(part(beat.keep, t)), y: 0 };
    if (moving) {
      if (single) {
        layer.marks.forEach((m, k) => {
          const p = dotAt(row.dots, k, perRow, pitch);
          (m.kind === "mb" ? mb : ticks).push({ x: p.x + moving.x, y: p.y });
        });
        pen.frame({ ...row.slab, x: row.slab.x + moving.x }, rgba(tone, 0.8));
      } else {
        const share = beat.come ? 1 - moving.x / (row.slot.x - row.slab.x) : moving.x / (row.slot.x - row.slab.x);
        pen.ctx.fillStyle = rgba(tone, 0.6);
        if (beat.come) pen.ctx.fillRect(row.slot.x + row.slot.w * share, row.slab.y, row.slab.w * share, row.slab.h);
        else pen.ctx.fillRect(row.slot.x + row.slot.w * (1 - share), row.slab.y, row.slot.w * share + 3, row.slab.h);
      }
    } else if (beat.run && t > beat.run[0] && t < beat.land) {
      const n = layer.marks.length;
      const total = beat.land - beat.run[0];
      const source = layer.takes[0] !== undefined ? layout.rows.get(layer.takes[0]) : undefined;
      const count = layer.takes[0] !== undefined ? (scene.layers.get(layer.takes[0])?.marks.length ?? 1) : 1;
      layer.marks.forEach((m, k) => {
        const from = m.input >= 0 ? layout.inputs.marks[m.input] : source ? dotAt(source.dots, k % Math.max(1, count), perRow, pitch) : undefined;
        if (!from) return;
        const wait = (k / Math.max(1, n)) * total * 0.35;
        const e = easeInOut(part([beat.run![0] + wait, beat.run![0] + wait + total * 0.65], t));
        const to = dotAt(row.dots, k, perRow, pitch);
        const bow = source ? -Math.sin(e * Math.PI) * Math.min(24, Math.max(0, Math.abs(to.x - from.x) - 100) * 0.12) : 0;
        (m.kind === "mb" ? mb : ticks).push({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e + bow });
      });
    }
    pen.dots(mb, shapeOf(isMade(shot, layer)), pitch, tone);
    pen.dots(ticks, "tick", Math.max(6, pitch), tone);
  }
}
