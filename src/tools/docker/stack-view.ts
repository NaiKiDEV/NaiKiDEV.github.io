import { dotAt, type Row } from "./layout.ts";
import type { Pen } from "./pen.ts";
import { rgba } from "./palette.ts";
import { dim, isMade, lookAt, pile, shapeOf, toneOf, type Look, type Shot } from "./shot.ts";
import type { Column, Layer, Mark } from "./scene.ts";
import { megabytes, seconds } from "./words.ts";

function dots(pen: Pen, shot: Shot, marks: readonly Mark[], origin: { x: number; y: number }, made: boolean, color: string, to = marks.length): void {
  const { pitch, perRow } = shot.layout;
  const p = pile(marks, origin, perRow, pitch, 0, to);
  pen.dots(p.mb, shapeOf(made), pitch, color);
  pen.dots(p.ticks, "tick", pitch, color);
}

function ghosts(pen: Pen, shot: Shot, marks: readonly Mark[], origin: { x: number; y: number }, color: string): void {
  const { pitch, perRow } = shot.layout;
  const p = pile(marks, origin, perRow, pitch);
  pen.dots(p.mb, "ring", pitch, color);
  pen.dots(p.ticks, "tick", pitch, color);
}

function drawSlab(pen: Pen, shot: Shot, layer: Layer, row: Row, look: Look): void {
  const { ctx, colors } = pen;
  const { slab } = row;
  const tone = toneOf(shot, layer, colors);
  const made = isMade(shot, layer);
  const full = shot.layout.labels === "full";
  if (layer.fate === "blocked" || layer.fate === "idle" || layer.fate === "error") {
    pen.frame(slab, layer.fate === "error" ? colors.error : rgba(colors.muted, 0.35), [3, 3]);
    return;
  }
  if (!look.seen) {
    pen.frame(slab, rgba(colors.muted, 0.4), [3, 3]);
    ghosts(pen, shot, layer.marks, row.dots, rgba(colors.muted, 0.35));
  } else if (look.done) {
    ctx.fillStyle = rgba(tone, 0.07);
    ctx.fillRect(slab.x, slab.y, slab.w, slab.h);
    pen.frame(slab, rgba(tone, 0.75));
    dots(pen, shot, layer.marks, row.dots, made, tone);
  } else {
    pen.frame(slab, rgba(tone, look.running ? 0.95 : 0.55), look.running ? null : [3, 3]);
    ghosts(pen, shot, layer.marks, row.dots, rgba(tone, 0.32));
    const flies = layer.takes.length > 0 || layer.marks.some((m) => m.input >= 0);
    if (look.running && !flies) dots(pen, shot, layer.marks, row.dots, made, tone, Math.round(layer.marks.length * look.shown));
  }
  if (full && layer.bytes > 0) {
    pen.mono(11);
    pen.write(megabytes(layer.bytes), slab.x + 6, slab.y + 13, look.done ? colors.text : colors.muted);
  }
}

function drawSlot(pen: Pen, shot: Shot, layer: Layer, row: Row, look: Look): void {
  const { ctx, colors } = pen;
  const { slot } = row;
  const { single, labels } = shot.layout;
  const full = labels === "full";
  const stored = look.keep >= 1 || layer.slot === "match";
  if (layer.stale.length > 0) {
    const offset = !single ? 3 : shot.layout.narrow ? 3 : 7;
    const older = Math.min(layer.stale.length, 2);
    const shift = stored ? offset : 0;
    for (let i = older - 1; i >= 0; i--) {
      const back = { x: slot.x - i * offset - shift, y: slot.y, w: slot.w, h: slot.h };
      if (i === 0 && !stored) {
        ctx.fillStyle = colors.bg;
        ctx.fillRect(back.x, back.y, back.w, back.h);
        pen.frame(back, rgba(colors.muted, 0.75));
        if (single) ghosts(pen, shot, layer.stale[0] ?? [], row.slotDots, rgba(colors.muted, 0.8));
        else hatch(pen, back.x, back.y, back.w, back.h, rgba(colors.muted, 0.6));
      } else {
        ctx.fillStyle = colors.bg;
        ctx.fillRect(back.x, back.y, back.w, back.h);
        hatch(pen, back.x, back.y, offset, back.h, rgba(colors.muted, 0.55));
        pen.frame(back, rgba(colors.muted, 0.7));
      }
    }
    if (single && full && !stored) {
      pen.sans(11);
      pen.write(shot.scene.plan.steps[layer.step]?.same === -1 ? "older entry" : "", slot.x + 6, slot.y + 13, colors.muted, slot.w - 12);
    }
  } else if (layer.slot === "dropped" && !stored) {
    pen.frame(slot, rgba(colors.muted, 0.6), [2, 2]);
  } else if (layer.slot === "empty" && !stored && layer.fate !== "shared" && layer.fate !== "blocked" && layer.fate !== "error") {
    pen.line(slot.x + 0.5, slot.y + 2, slot.x + 0.5, slot.y + slot.h - 2, rgba(colors.muted, 0.35), [1, 3]);
  }
  if (layer.slot === "match") {
    const tone = look.seen ? colors.cached : colors.muted;
    entry(pen, shot, layer, row, tone, false);
  } else if (stored) entry(pen, shot, layer, row, colors.made, true);
}

function entry(pen: Pen, shot: Shot, layer: Layer, row: Row, tone: string, made: boolean): void {
  const { ctx, colors } = pen;
  const { slot } = row;
  ctx.fillStyle = colors.bg;
  ctx.fillRect(slot.x, slot.y, slot.w, slot.h);
  ctx.fillStyle = rgba(tone, shot.layout.single ? 0.07 : 0.55);
  ctx.fillRect(slot.x, slot.y, slot.w, slot.h);
  pen.frame(slot, rgba(tone, 0.75));
  if (!shot.layout.single) return;
  dots(pen, shot, layer.marks, row.slotDots, made, tone);
  if (shot.layout.labels === "full") {
    pen.mono(11);
    pen.write(shot.layout.narrow ? layer.key.slice(0, 7) : `key ${layer.key.slice(0, 8)}`, slot.x + 6, slot.y + 13, colors.muted, slot.w - 10);
  }
}

function hatch(pen: Pen, x: number, y: number, w: number, h: number, color: string): void {
  const { ctx } = pen;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.beginPath();
  for (let d = -h; d < w; d += 4) {
    ctx.moveTo(x + d, y + h);
    ctx.lineTo(x + d + h, y);
  }
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
}

function node(pen: Pen, layer: Layer, x: number, y: number, look: Look): void {
  const { ctx, colors } = pen;
  const cause = causedBy(layer);
  ctx.beginPath();
  ctx.fillStyle = colors.bg;
  if (!look.seen || layer.fate === "blocked" || layer.fate === "idle") {
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(colors.muted, 0.8);
    ctx.stroke();
    return;
  }
  if (layer.fate === "error" || layer.first) {
    const tone = layer.fate === "error" ? colors.error : cause ? colors.changed : colors.made;
    ctx.arc(x, y, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = tone;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 2.2, y - 2.2);
    ctx.lineTo(x + 2.2, y + 2.2);
    ctx.moveTo(x + 2.2, y - 2.2);
    ctx.lineTo(x - 2.2, y + 2.2);
    ctx.stroke();
    ctx.lineWidth = 1;
    return;
  }
  if (layer.fate === "made") {
    ctx.fillStyle = colors.made;
    ctx.fillRect(x - 3, y - 3, 6, 6);
    return;
  }
  ctx.arc(x, y, 3.4, 0, Math.PI * 2);
  ctx.fillStyle = colors.cached;
  ctx.fill();
}

export function causedBy(layer: Layer): boolean {
  return layer.first && (layer.changed.length > 0 || layer.why === "base image changed");
}

function reasonOf(layer: Layer): string {
  if (layer.fate === "cached") return layer.why || "from the cache";
  return layer.why;
}

function drawText(pen: Pen, shot: Shot, layer: Layer, row: Row, look: Look): void {
  const { colors } = pen;
  const { labels, narrow } = shot.layout;
  const { text } = row;
  const quiet = layer.fate === "blocked" || layer.fate === "idle";
  const main = quiet ? rgba(colors.text, 0.5) : colors.text;
  const small = narrow ? 11 : 12;
  if (labels === "full" || labels === "line") {
    const cy = text.y + text.h / 2;
    const y = labels === "full" ? cy - 2.5 : cy + 4;
    const time = layer.fate === "made" ? seconds(layer.seconds) : "";
    pen.mono(small);
    const number = `${layer.line}`;
    pen.write(number, text.x, y, colors.muted);
    const at = text.x + (narrow ? 14 : 22);
    const room = text.x + text.w - at;
    pen.mono(11);
    const timeW = labels === "line" && time ? 44 : 0;
    pen.mono(small);
    const used = pen.write(narrow ? layer.text.replace(" --mount", "") : layer.text, at, y, main, room - timeW);
    pen.mono(11);
    if (time) pen.write(time, text.x + text.w, labels === "full" ? cy + 11.5 : y, look.seen ? colors.made : colors.muted, Infinity, "right");
    if (labels === "full") {
      pen.sans(11);
      const cause = causedBy(layer);
      const tone = !look.seen ? colors.muted : layer.fate === "error" ? colors.error : cause ? colors.changed : colors.muted;
      pen.write(reasonOf(layer), at, cy + 11.5, tone, room - (time ? 42 : 0));
      const from = at + used + 6;
      const end = row.slab.x - 3;
      if (end - from > 8 && !quiet && layer.fate !== "error") {
        const tint = rgba(look.seen ? toneOf(shot, layer, colors) : colors.muted, look.done ? 0.7 : 0.35);
        pen.line(from, cy - 6, end, cy - 6, tint, look.done ? null : [2, 3]);
      }
    }
  } else if (labels === "short") {
    pen.mono(11);
    const n = String(layer.line);
    pen.write(n, text.x - 3, text.y + 10.5, colors.muted, Infinity, "right");
    pen.write(layer.short, text.x + 1, text.y + 10.5, main, text.w - 2);
  }
}

function drawSingle(pen: Pen, shot: Shot, column: Column): void {
  const { colors, ctx } = pen;
  let below: { x: number; y: number; ok: boolean } | null = null;
  for (const layer of column.layers) {
    const row = shot.layout.rows.get(layer.step);
    if (!row) continue;
    const look = lookAt(shot, layer.step);
    const good = layer.fate === "cached" || layer.fate === "shared";
    const quiet = layer.fate === "blocked" || layer.fate === "idle";
    ctx.globalAlpha = dim(shot, layer.step);
    if (below) {
      const tone = !look.seen || quiet ? rgba(colors.muted, 0.5) : good ? colors.cached : colors.made;
      const cut = layer.first && look.seen && below.ok;
      pen.line(below.x, below.y, row.node.x, cut ? row.node.y + row.box.h * 0.32 : row.node.y, cut ? colors.cached : tone, quiet || !look.seen ? [2, 3] : null, 1.2);
    }
    below = { ...row.node, ok: good && look.seen };
    if (look.seen && !quiet && layer.fate !== "error") {
      const from = row.slot.x + row.slot.w;
      if (layer.slot === "match") pen.line(from, row.node.y, row.node.x, row.node.y, colors.cached, null, 1.2);
      else if (look.keep > 0) pen.line(row.node.x, row.node.y, row.node.x - (row.node.x - from) * look.keep, row.node.y, rgba(colors.made, 0.6));
      else if (layer.slot === "stale" && layer.first) pen.line(from, row.node.y, from + (row.node.x - from) * 0.45, row.node.y, rgba(colors.muted, 0.8));
    }
    drawSlot(pen, shot, layer, row, look);
    drawSlab(pen, shot, layer, row, look);
    drawText(pen, shot, layer, row, look);
    node(pen, layer, row.node.x, row.node.y, look);
  }
  ctx.globalAlpha = 1;
}

function drawConfig(pen: Pen, shot: Shot, column: Column, index: number): void {
  const { colors, ctx } = pen;
  const box = shot.layout.columns[index]?.config;
  if (!box) return;
  const failed = shot.scene.plan.error !== "";
  const { slab, lines, more } = box;
  const landed = shot.built && shot.t >= shot.clock.stop;
  const tint = failed ? rgba(colors.muted, 0.35) : rgba(colors.text, landed ? 0.7 : 0.4);
  const own = column.config.map((c) => c.step);
  ctx.globalAlpha = shot.lit && !own.some((s) => shot.lit?.has(s)) ? 0.4 : 1;
  pen.frame(slab, tint, landed ? null : [3, 3]);
  if (slab.h > 20) pen.frame({ x: slab.x + 3, y: slab.y + 3, w: slab.w - 6, h: slab.h - 6 }, rgba(colors.text, landed ? 0.3 : 0.14));
  if (shot.layout.single) {
    pen.sans(11);
    if (slab.h > 9) pen.write("config", slab.x + (shot.layout.narrow ? 6 : 9), slab.y + slab.h / 2 + 4, landed ? colors.text : colors.muted);
    const row = shot.layout.columns[index]?.rows[0];
    if (!row) return;
    const at = row.text.x + (shot.layout.narrow ? 14 : 22);
    for (const line of lines) {
      const c = column.config.find((x) => x.step === line.step);
      if (!c) continue;
      ctx.globalAlpha = dim(shot, c.step);
      pen.mono(shot.layout.narrow ? 11 : 12);
      const many = shot.layout.narrow && column.config.length > 1;
      if (!many) pen.write(String(c.line), row.text.x, line.y + 4, colors.muted);
      pen.write(many ? column.config.map((x) => x.text.split(" ")[0]).join(", ") : c.text, many ? row.text.x : at, line.y + 4, rgba(colors.text, failed ? 0.45 : 0.72), row.text.x + row.text.w - at);
    }
    if (more) {
      pen.sans(11);
      pen.write(`${more} more`, at, slab.y + 11, colors.muted);
    }
  } else if (shot.layout.labels === "short") {
    pen.sans(11);
    pen.write("config", slab.x + 1, slab.y - 3.5, colors.muted);
  }
  ctx.globalAlpha = 1;
}

function drawInherited(pen: Pen, shot: Shot, column: Column, index: number): void {
  const box = shot.layout.columns[index];
  if (!box?.inherited) return;
  const { colors, ctx } = pen;
  const { pitch, perRow, labels } = shot.layout;
  const lit = shot.lit === null || column.layers.some((l) => shot.lit?.has(l.step)) || column.inherited.some((s) => shot.lit?.has(s));
  ctx.globalAlpha = lit ? 1 : 0.4;
  pen.frame(box.inherited, rgba(colors.muted, column.needed ? 0.5 : 0.3), column.needed ? null : [3, 3]);
  let k = 0;
  const solid: { x: number; y: number }[] = [];
  const open: { x: number; y: number }[] = [];
  const ticks: { x: number; y: number }[] = [];
  for (const step of column.inherited) {
    const layer = shot.scene.layers.get(step);
    if (!layer) continue;
    const landed = column.needed && lookAt(shot, step).done;
    for (const m of layer.marks) {
      (m.kind !== "mb" ? ticks : landed ? solid : open).push(dotAt(box.inheritedDots, k, perRow, pitch));
      k += 1;
    }
  }
  pen.dots(solid, "round", pitch, rgba(colors.text, 0.3));
  pen.dots(open, "ring", pitch, rgba(colors.muted, 0.32));
  pen.dots(ticks, "tick", pitch, rgba(colors.text, 0.3));
  if (labels === "short") {
    pen.sans(11);
    pen.write(`from ${shot.scene.columns[column.base]?.name ?? ""}`, box.inherited.x + 1, box.inherited.y - 3.5, rgba(colors.muted, column.needed ? 1 : 0.7), box.w - 14);
  }
  ctx.globalAlpha = 1;
}

function drawStage(pen: Pen, shot: Shot, column: Column, index: number): void {
  const { colors, ctx } = pen;
  const box = shot.layout.columns[index];
  if (!box) return;
  const lit = shot.lit === null || column.layers.some((l) => shot.lit?.has(l.step));
  ctx.globalAlpha = lit ? 1 : 0.35;
  const left = box.x + (shot.layout.narrow ? 0 : 1);
  pen.sans(shot.layout.narrow ? 11 : 12, 560);
  const name = pen.write(column.name, left, 12, column.needed ? colors.text : colors.muted, box.w + 4);
  if (column.target) pen.line(left, 16.5, left + name, 16.5, colors.text, null, 1.4);
  pen.mono(11);
  const sized = column.needed && column.bytes > 0;
  pen.write(sized ? megabytes(column.bytes) : column.needed ? "" : shot.layout.narrow ? "unused" : "not built", left, 30, column.target ? colors.text : colors.muted, box.w + 4);
  ctx.globalAlpha = 1;
  drawInherited(pen, shot, column, index);
  for (const layer of column.layers) {
    const row = shot.layout.rows.get(layer.step);
    if (!row) continue;
    const look = lookAt(shot, layer.step);
    ctx.globalAlpha = dim(shot, layer.step);
    drawSlot(pen, shot, layer, row, look);
    drawSlab(pen, shot, layer, row, look);
    drawText(pen, shot, layer, row, look);
    if (look.seen && (layer.first || layer.fate === "error")) node(pen, layer, row.node.x, row.node.y, look);
  }
  ctx.globalAlpha = 1;
}

export function drawStacks(pen: Pen, shot: Shot): void {
  shot.scene.columns.forEach((column, i) => {
    if (shot.layout.single) drawSingle(pen, shot, column);
    else drawStage(pen, shot, column, i);
    drawConfig(pen, shot, column, i);
  });
}
