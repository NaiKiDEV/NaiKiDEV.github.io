import { HALF, type Point } from "./data.ts";
import { decoded } from "./quantise.ts";
import { rgba } from "./palette.ts";
import type { Shot } from "./scene.ts";
import { Sheet, lit, type Box, type Focus } from "./sheet.ts";

export class PlaneView {
  private readonly sheet: Sheet;
  private readonly base: Sheet;
  private baseKey = "";
  box: Box = { x: 0, y: 0, w: 1, h: 1 };

  constructor(sheet: Sheet) {
    this.sheet = sheet;
    this.base = new Sheet(document.createElement("canvas"));
  }

  place(box: Box): void {
    this.box = box;
    this.base.resize(box.w, box.h);
    this.baseKey = "";
  }

  private get unit(): number {
    return this.box.w / (HALF * 2);
  }

  px(x: number): number {
    return (x + HALF) * this.unit;
  }

  py(y: number): number {
    return (HALF - y) * this.unit;
  }

  toPlane(x: number, y: number): Point {
    const edge = HALF - 1;
    const hold = (v: number): number => Math.max(-edge, Math.min(edge, v));
    return { x: hold((x - this.box.x) / this.unit - HALF), y: hold(HALF - (y - this.box.y) / this.unit) };
  }

  private grid(): void {
    const { ctx, colors } = this.base;
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let v = -HALF + 10; v < HALF; v += 10) {
      const x = Math.round(this.px(v)) + 0.5;
      const y = Math.round(this.py(v)) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.box.h);
      ctx.moveTo(0, y);
      ctx.lineTo(this.box.w, y);
    }
    ctx.stroke();
  }

  private outline(shape: readonly Point[]): Path2D {
    const path = new Path2D();
    shape.forEach((p, i) => (i ? path.lineTo(this.px(p.x), this.py(p.y)) : path.moveTo(this.px(p.x), this.py(p.y))));
    path.closePath();
    return path;
  }

  private drawBase(s: Shot, focus: Focus): void {
    const { base } = this;
    const { ctx, colors } = base;
    const small = this.box.w < 320;
    base.clear();
    this.grid();
    const { xs, ys, count } = s.vectors;

    if (s.cells) {
      ctx.strokeStyle = focus.has("cells") ? colors.text : colors.lineStrong;
      ctx.lineWidth = 1;
      ctx.globalAlpha = lit(focus, "cells", "searched");
      for (const shape of s.cells.shapes) if (shape.length) ctx.stroke(this.outline(shape));
      ctx.strokeStyle = colors.muted;
      ctx.globalAlpha = focus.has("cells") ? 1 : 0.6 * lit(focus, "cells");
      ctx.beginPath();
      for (const c of s.cells.ivf.centres) {
        const x = this.px(c.x);
        const y = this.py(c.y);
        ctx.moveTo(x - 3, y);
        ctx.lineTo(x + 3, y);
        ctx.moveTo(x, y - 3);
        ctx.lineTo(x, y + 3);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    if (s.graph) {
      ctx.strokeStyle = colors.text;
      ctx.lineWidth = focus.has("links") ? 0.9 : 0.7;
      ctx.globalAlpha = focus.has("links") ? 0.6 : 0.2 * lit(focus, "links", "route");
      ctx.beginPath();
      for (const id of s.graph.layers[0]!) {
        for (const o of s.graph.links(id, 0)) {
          if (o < id && s.graph.links(o, 0).includes(id)) continue;
          ctx.moveTo(this.px(xs[id]!), this.py(ys[id]!));
          ctx.lineTo(this.px(xs[o]!), this.py(ys[o]!));
        }
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    if (s.codes) {
      const places = new Map<string, Point>();
      ctx.strokeStyle = colors.code;
      ctx.lineWidth = 0.7;
      ctx.globalAlpha = (s.codes.z.code === "binary" ? 0.14 : 0.34) * lit(focus, "codes");
      ctx.beginPath();
      for (let id = 0; id < count; id++) {
        const p = decoded(s.codes.z, id);
        places.set(`${s.codes.z.codes[0][id]},${s.codes.z.codes[1][id]}`, p);
        ctx.moveTo(this.px(xs[id]!), this.py(ys[id]!));
        ctx.lineTo(this.px(p.x), this.py(p.y));
      }
      ctx.stroke();
      const arm = places.size < 10 ? 7 : places.size < 400 ? 2.6 : 1.6;
      ctx.lineWidth = places.size < 10 ? 1.6 : 1;
      ctx.globalAlpha = lit(focus, "codes");
      ctx.beginPath();
      for (const p of places.values()) {
        const x = this.px(p.x);
        const y = this.py(p.y);
        ctx.moveTo(x - arm, y - arm);
        ctx.lineTo(x + arm, y + arm);
        ctx.moveTo(x + arm, y - arm);
        ctx.lineTo(x - arm, y + arm);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    const r = small ? 1.05 : 1.45;
    for (let id = 0; id < count; id++) {
      const x = this.px(xs[id]!);
      const y = this.py(ys[id]!);
      if (s.deleted?.[id]) {
        ctx.globalAlpha = focus.has("deleted") ? 1 : 0.45 * lit(focus, "deleted");
        ctx.strokeStyle = colors.muted;
        ctx.lineWidth = 1;
        const a = small ? 1.4 : 2;
        ctx.beginPath();
        ctx.moveTo(x - a, y - a);
        ctx.lineTo(x + a, y + a);
        ctx.moveTo(x + a, y - a);
        ctx.lineTo(x - a, y + a);
        ctx.stroke();
        continue;
      }
      if (id >= s.added) {
        ctx.globalAlpha = 0.9 * lit(focus, "added");
        ctx.fillStyle = colors.added;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
        continue;
      }
      ctx.fillStyle = colors.text;
      if (s.allowed) {
        const yes = s.allowed[id] === 1;
        ctx.globalAlpha = yes ? lit(focus, "matches") : 0.26;
        base.dot(x, y, yes ? r * 1.5 : r * 0.8);
      } else {
        ctx.globalAlpha = 0.5 * (focus.size ? 0.6 : 1);
        base.dot(x, y, r);
      }
    }
    ctx.globalAlpha = 1;
  }

  private zone(s: Shot): void {
    const { ctx, colors } = this.sheet;
    const { query: q, truth } = s;
    const last = truth[truth.length - 1];
    if (!last) return;
    ctx.strokeStyle = colors.query;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    if (s.measure === "euclidean") {
      ctx.arc(this.px(q.x), this.py(q.y), last.d * this.unit, 0, Math.PI * 2);
    } else {
      const size = Math.hypot(q.x, q.y) || 1;
      if (s.measure === "cosine") {
        const turn = Math.acos(Math.max(-1, Math.min(1, 1 - last.d)));
        const at = Math.atan2(q.y, q.x);
        for (const a of [at - turn, at + turn]) {
          ctx.moveTo(this.px(0), this.py(0));
          ctx.lineTo(this.px(Math.cos(a) * HALF * 3), this.py(Math.sin(a) * HALF * 3));
        }
      } else {
        const along = -last.d / size;
        const nx = q.x / size;
        const ny = q.y / size;
        ctx.moveTo(this.px(nx * along - ny * HALF * 3), this.py(ny * along + nx * HALF * 3));
        ctx.lineTo(this.px(nx * along + ny * HALF * 3), this.py(ny * along - nx * HALF * 3));
      }
    }
    ctx.globalAlpha = 0.75;
    ctx.stroke();
    ctx.setLineDash([]);
    if (s.measure === "euclidean") {
      ctx.globalAlpha = 0.05;
      ctx.fillStyle = colors.query;
      ctx.fill();
    }
    if (s.measure !== "euclidean") {
      ctx.strokeStyle = colors.text;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.moveTo(this.px(0), this.py(0));
      ctx.lineTo(this.px(q.x), this.py(q.y));
      ctx.stroke();
      ctx.fillStyle = colors.text;
      this.sheet.dot(this.px(0), this.py(0), 2.4);
      ctx.globalAlpha = 1;
      this.sheet.text("origin", this.px(0) + 6, this.py(0) + 14, colors.text);
    }
    ctx.globalAlpha = 1;
  }

  draw(s: Shot, key: string, progress: number, focus: Focus): void {
    const { sheet, box } = this;
    const { ctx, colors } = sheet;
    const baseKey = `${key}|${[...focus].sort().join()}`;
    if (baseKey !== this.baseKey) {
      this.baseKey = baseKey;
      this.drawBase(s, focus);
    }
    const small = box.w < 320;
    const { xs, ys } = s.vectors;
    const settled = progress >= 1;

    ctx.save();
    ctx.translate(box.x, box.y);
    ctx.beginPath();
    ctx.rect(0, 0, box.w, box.h);
    ctx.clip();

    if (s.cells) {
      let reached = 0;
      const budget = progress * s.order.length;
      for (const list of s.cells.probed) {
        if (!settled && reached > budget) break;
        reached += s.cells.ivf.lists[list]!.length;
        const shape = s.cells.shapes[list]!;
        if (!shape.length) continue;
        const path = this.outline(shape);
        ctx.globalAlpha = lit(focus, "searched");
        ctx.fillStyle = rgba(colors.compared, focus.has("searched") ? 0.2 : 0.1);
        ctx.fill(path);
        ctx.strokeStyle = rgba(colors.compared, 0.75);
        ctx.lineWidth = 1;
        ctx.stroke(path);
      }
      ctx.globalAlpha = 1;
    }

    ctx.drawImage(this.base.canvas, 0, 0, this.base.canvas.width, this.base.canvas.height, 0, 0, box.w, box.h);

    const order = s.codes ? s.codes.ranked.slice(0, s.codes.rescored) : s.graph ? s.graph.seen.map((v) => v.node) : s.order;
    const shown = settled ? order.length : Math.floor(progress * order.length);
    ctx.fillStyle = colors.compared;
    ctx.globalAlpha = 0.92 * lit(focus, "compared", "rescored");
    const cr = small ? 1.25 : s.mode === "exact" ? 1.55 : 1.9;
    for (let i = 0; i < shown; i++) {
      const id = order[i]!;
      if (s.allowed) {
        const yes = s.allowed[id] === 1;
        sheet.dot(this.px(xs[id]!), this.py(ys[id]!), yes ? cr * 1.35 : cr * 0.72);
      } else {
        sheet.dot(this.px(xs[id]!), this.py(ys[id]!), cr);
      }
    }
    ctx.globalAlpha = 1;

    if (s.graph) {
      const { walk } = s.graph;
      for (const upper of [true, false]) {
        ctx.strokeStyle = colors.text;
        ctx.lineWidth = small ? 1.1 : 1.5;
        ctx.globalAlpha = (upper ? 0.75 : 1) * lit(focus, "route");
        ctx.setLineDash(upper ? [3, 3] : []);
        ctx.beginPath();
        for (const w of walk) {
          if (w.from < 0 || w.layer > 0 !== upper || (!settled && w.at > shown)) continue;
          ctx.moveTo(this.px(xs[w.from]!), this.py(ys[w.from]!));
          ctx.lineTo(this.px(xs[w.node]!), this.py(ys[w.node]!));
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      const start = s.graph.seen[0]!.node;
      ctx.lineWidth = 1.3;
      ctx.globalAlpha = lit(focus, "route");
      const e = small ? 3 : 4;
      ctx.strokeRect(this.px(xs[start]!) - e, this.py(ys[start]!) - e, e * 2, e * 2);
      ctx.globalAlpha = 1;
    }

    this.zone(s);

    const found = new Set(s.hits.map((h) => h.id));
    const rr = small ? 3.7 : 5.2;
    if (settled) {
      ctx.fillStyle = colors.query;
      ctx.globalAlpha = lit(focus, "returned");
      for (const h of s.hits) sheet.dot(this.px(xs[h.id]!), this.py(ys[h.id]!), small ? 2.2 : 3);
    }
    ctx.lineWidth = 1.2;
    for (const h of s.truth) {
      const gone = settled && !found.has(h.id);
      ctx.strokeStyle = gone ? colors.missed : colors.text;
      ctx.globalAlpha = gone ? lit(focus, "missed", "true") : lit(focus, "true");
      ctx.setLineDash(gone ? [2.5, 2] : []);
      ctx.lineWidth = gone ? 1.7 : 1.2;
      sheet.ring(this.px(xs[h.id]!), this.py(ys[h.id]!), rr);
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    this.query(s.query, focus);
    ctx.restore();

    if (s.graph && s.graph.layers.length > 1) {
      ctx.fillStyle = "#121416";
      ctx.globalAlpha = 0.8;
      ctx.fillRect(box.x + 1, box.y + 1, 50, 19);
      ctx.globalAlpha = 1;
      sheet.text("Layer 0", box.x + 7, box.y + 14, focus.has("layers") ? colors.query : colors.text, "left", "strong");
    }

    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 1;
    ctx.strokeRect(box.x + 0.5, box.y + 0.5, Math.round(box.w) - 1, Math.round(box.h) - 1);
  }

  private query(q: Point, focus: Focus): void {
    const { ctx, colors } = this.sheet;
    const x = this.px(q.x);
    const y = this.py(q.y);
    const arm = this.box.w < 320 ? 7 : 10;
    ctx.globalAlpha = lit(focus, "query");
    for (const [tone, width] of [
      ["#121416", 4],
      [colors.query, 1.7],
    ] as const) {
      ctx.strokeStyle = tone;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x - arm, y);
      ctx.lineTo(x - 3, y);
      ctx.moveTo(x + 3, y);
      ctx.lineTo(x + arm, y);
      ctx.moveTo(x, y - arm);
      ctx.lineTo(x, y - 3);
      ctx.moveTo(x, y + 3);
      ctx.lineTo(x, y + arm);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}
