import { measured } from "./exact.ts";
import type { Spread } from "./lab.ts";
import type { GraphPart, Shot } from "./scene.ts";
import { HALF } from "./data.ts";
import { Sheet, lit, type Box, type Focus } from "./sheet.ts";

export interface DetailPaint {
  readonly shot: Shot;
  readonly spreads: readonly Spread[] | null;
  readonly progress: number;
  readonly focus: Focus;
}

const HEAD = 11;
const DESCENT = 70;

function percent(v: number): string {
  return `${Math.round(v * 100)}%`;
}

export class DetailView {
  private readonly sheet: Sheet;

  constructor(sheet: Sheet) {
    this.sheet = sheet;
  }

  draw(box: Box, p: DetailPaint): void {
    const { ctx } = this.sheet;
    ctx.save();
    ctx.translate(box.x, box.y);
    ctx.beginPath();
    ctx.rect(-4, -4, box.w + 8, box.h + 8);
    ctx.clip();
    const { shot } = p;
    if (shot.mode === "exact") this.distances(box, p);
    else if (shot.cells) this.lists(box, p);
    else if (shot.graph && shot.mode !== "updated") this.graph(box, p, shot.graph);
    else if (shot.codes) this.codes(box, p);
    else this.field(box, p);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  private head(box: Box, title: string, note: string, y: number, on: boolean): void {
    const { colors } = this.sheet;
    const w = this.sheet.text(title, 0, y, on ? colors.query : colors.text, "left", "strong");
    if (note && w + 12 + note.length * 6 < box.w) this.sheet.text(note, box.w, y, colors.muted, "right");
  }

  private distances(box: Box, p: DetailPaint): void {
    const { ctx, colors } = this.sheet;
    const { shot } = p;
    const { vectors, query } = shot;
    const own = new Float64Array(vectors.count);
    for (let id = 0; id < vectors.count; id++) own[id] = measured("euclidean", vectors, id, query);
    const farthest = own.reduce((a, b) => Math.max(a, b), 0);
    const least = own.reduce((a, b) => Math.min(a, b), Infinity);
    const narrow = box.w < 150;
    const rows: { label: string; shares: Float64Array; nearest: number; own: boolean }[] = [
      { label: "2 dimensions", shares: own.map((d) => d / farthest), nearest: least / farthest, own: true },
      ...(p.spreads ?? []).map((s) => ({ label: `${s.dimensions.toLocaleString("en-US")}${narrow && s.dimensions > 999 ? " dims" : " dimensions"}`, shares: s.shares, nearest: s.nearest, own: false })),
    ];
    const straight = shot.measure === "euclidean" ? (narrow ? "Distances to query" : "Distances to the query") : narrow ? "Straight line" : "Straight-line distances";
    this.head(box, straight, "", HEAD, p.focus.has("distances"));
    const second = 20;
    const top = 20;
    const foot = 18;
    const rowH = (box.h - top - foot - second) / 4;
    this.head(box, "Random vectors", "", top + rowH + second - 6, p.focus.has("distances"));
    const bins = Math.max(24, Math.floor(box.w / 3.5));
    const pitch = box.w / bins;
    const returned = new Set(shot.hits.map((h) => h.id));
    rows.forEach((row, n) => {
      const y0 = top + n * rowH + (n ? second : 0);
      const base = Math.round(y0 + rowH - 9) + 0.5;
      const height = rowH - 9 - 20;
      const counts = new Int32Array(bins);
      row.shares.forEach((s) => counts[Math.min(bins - 1, Math.floor(s * bins))]!++);
      const most = counts.reduce((a, b) => Math.max(a, b), 1);
      sheetLabel(this.sheet, row.label, `${percent(row.nearest)}`, box.w, y0 + 12, narrow);
      ctx.globalAlpha = lit(p.focus, "distances");
      ctx.strokeStyle = colors.lineStrong;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, base);
      ctx.lineTo(box.w, base);
      ctx.stroke();
      ctx.fillStyle = row.own ? colors.compared : colors.muted;
      counts.forEach((c, i) => {
        if (!c) return;
        const h = Math.max(1, (c / most) * height);
        ctx.fillRect(i * pitch + pitch * 0.2, base - h, Math.max(1, pitch * 0.5), h);
      });
      const nx = row.nearest * box.w;
      ctx.fillStyle = colors.text;
      ctx.beginPath();
      ctx.moveTo(nx, base + 1.5);
      ctx.lineTo(nx - 3.5, base + 7);
      ctx.lineTo(nx + 3.5, base + 7);
      ctx.closePath();
      ctx.fill();
      if (row.own && p.progress >= 1) {
        ctx.globalAlpha = lit(p.focus, "distances", "returned");
        ctx.fillStyle = colors.query;
        for (const id of returned) {
          const at = row.shares[id]! * box.w;
          ctx.fillRect(at - 0.75, base - height - 2, 1.5, height + 2);
        }
      }
      ctx.globalAlpha = 1;
    });
    if (!narrow) this.sheet.text("0", 0, box.h - 2, colors.muted, "left", "mono");
    this.sheet.text("farthest", box.w, box.h - 2, colors.muted, "right");
    ctx.fillStyle = colors.text;
    const kx = narrow ? 4 : 60;
    ctx.beginPath();
    ctx.moveTo(kx, box.h - 11);
    ctx.lineTo(kx - 3.5, box.h - 5);
    ctx.lineTo(kx + 3.5, box.h - 5);
    ctx.closePath();
    ctx.fill();
    this.sheet.text("nearest", kx + 7, box.h - 2, colors.text);
  }

  private lists(box: Box, p: DetailPaint): void {
    const { ctx, colors } = this.sheet;
    const { shot } = p;
    const cells = shot.cells!;
    const { ranked, probed } = cells;
    const lists = cells.ivf.lists;
    const narrow = box.w < 150;
    const top = 19;
    const rowH = (box.h - top) / ranked.length;
    const numbers = rowH >= 11;
    this.head(box, narrow ? "Nearest lists" : "Lists, nearest first", numbers && !narrow ? "vectors" : "", HEAD, p.focus.has("lists"));
    const plot = box.w - (numbers ? 28 : 3);
    const longest = lists.reduce((n, l) => Math.max(n, l.length), 1);
    let pitch = Math.min(4.6, rowH - 2);
    while (Math.floor(plot / pitch) * Math.max(1, Math.floor((rowH - 2) / pitch)) < longest) pitch *= 0.97;
    const per = Math.floor(plot / pitch);
    const r = pitch * 0.33;
    const found = new Set(shot.hits.map((h) => h.id));
    const truth = new Set(shot.truth.map((h) => h.id));
    const settled = p.progress >= 1;
    let reached = 0;
    const budget = settled ? Infinity : p.progress * shot.order.length;
    const marked: { x: number; y: number; missed: boolean }[] = [];
    ranked.forEach((list, row) => {
      const y0 = top + row * rowH;
      const searched = row < probed.length && reached < budget;
      const from = reached;
      lists[list]!.forEach((id, i) => {
        const x = (i % per) * pitch + pitch / 2;
        const y = y0 + 1 + Math.floor(i / per) * pitch + pitch / 2;
        const seen = searched && from + i < budget;
        ctx.fillStyle = seen ? colors.compared : colors.muted;
        ctx.globalAlpha = (seen ? 1 : shot.deleted?.[id] ? 0.25 : 0.55) * lit(p.focus, "lists", ...(row < probed.length ? ["searched", "compared"] : []));
        this.sheet.dot(x, y, r);
        if (truth.has(id)) marked.push({ x, y, missed: settled && !found.has(id) });
      });
      if (row < probed.length) reached += lists[list]!.length;
      ctx.globalAlpha = 1;
      if (numbers) this.sheet.text(String(lists[list]!.length), box.w, y0 + Math.min(rowH - 1.5, 10), row < probed.length ? colors.compared : colors.muted, "right", "mono");
    });
    for (const m of marked) {
      const size = Math.max(2.6, r * 1.9);
      if (m.missed) {
        ctx.strokeStyle = colors.missed;
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = lit(p.focus, "missed", "true");
        this.sheet.ring(m.x, m.y, size + 0.6);
      } else {
        ctx.fillStyle = settled ? colors.query : colors.text;
        ctx.globalAlpha = lit(p.focus, "returned", "true");
        this.sheet.dot(m.x, m.y, size);
      }
    }
    ctx.globalAlpha = 1;
    const line = Math.round(top + probed.length * rowH) + 0.5;
    ctx.strokeStyle = colors.compared;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, line);
    ctx.lineTo(box.w, line);
    ctx.stroke();
  }

  private graph(box: Box, p: DetailPaint, g: GraphPart): void {
    const uppers = g.layers.length - 1;
    let used = 0;
    if (uppers > 0) {
      const gap = 10;
      const columns = 2;
      const shown = uppers + (uppers % columns);
      const rows = shown / columns;
      const across = (box.w - gap) / columns;
      const shared = Math.min(across, (box.h * 0.72) / rows - 24);
      const size = box.h - rows * (shared + 26) - 2 >= DESCENT ? shared : Math.min(across, box.h / rows - 26);
      for (let n = 0; n < shown; n++) {
        this.layer(p, g, uppers - n, (n % columns) * (size + gap), Math.floor(n / columns) * (size + 26), size, box.w < 150);
      }
      used = rows * (size + 26) + 2;
    }
    this.descent({ x: 0, y: used, w: box.w, h: box.h - used }, p, g);
  }

  private layer(p: DetailPaint, g: GraphPart, layer: number, x: number, y: number, size: number, narrow: boolean): void {
    const { ctx, colors } = this.sheet;
    const { xs, ys } = p.shot.vectors;
    const ids = g.layers[layer]!;
    const on = lit(p.focus, "layers", "route");
    const unit = size / (HALF * 2);
    const px = (id: number): number => x + (xs[id]! + HALF) * unit;
    const py = (id: number): number => y + 16 + (HALF - ys[id]!) * unit;
    const w = this.sheet.text(`${narrow ? "L" : "Layer "}${layer}`, x, y + HEAD, p.focus.has("layers") ? colors.query : colors.text, "left", "strong");
    const held = ids.length.toLocaleString("en-US");
    if (w + 4 + held.length * 6.7 < size) this.sheet.text(held, x + size, y + HEAD, colors.muted, "right", "mono");
    ctx.globalAlpha = on;
    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(x) + 0.5, Math.round(y + 16) + 0.5, Math.round(size) - 1, Math.round(size) - 1);
    ctx.strokeStyle = colors.text;
    ctx.lineWidth = ids.length > 500 ? 0.4 : 0.6;
    ctx.globalAlpha = (ids.length > 500 ? 0.16 : 0.3) * on;
    ctx.beginPath();
    for (const id of ids) {
      for (const o of g.links(id, layer)) {
        ctx.moveTo(px(id), py(id));
        ctx.lineTo(px(o), py(o));
      }
    }
    ctx.stroke();
    ctx.globalAlpha = 0.7 * on;
    ctx.fillStyle = colors.text;
    const r = ids.length > 500 ? 0.45 : ids.length > 150 ? 0.8 : ids.length > 40 ? 1.1 : 1.6;
    for (const id of ids) this.sheet.dot(px(id), py(id), r);
    const shown = p.progress >= 1 ? Infinity : p.progress * g.seen.length;
    ctx.globalAlpha = on;
    ctx.fillStyle = colors.compared;
    g.seen.forEach((s, i) => {
      if (s.layer === layer && i < shown) this.sheet.dot(px(s.node), py(s.node), r + 0.7);
    });
    ctx.strokeStyle = colors.text;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    let last = -1;
    for (const w of g.walk) {
      if (w.layer !== layer || w.at > shown) continue;
      last = w.node;
      if (w.from < 0) continue;
      ctx.moveTo(px(w.from), py(w.from));
      ctx.lineTo(px(w.node), py(w.node));
    }
    ctx.stroke();
    if (last >= 0) {
      ctx.lineWidth = 1.2;
      ctx.strokeRect(px(last) - 3, py(last) - 3, 6, 6);
    }
    const q = p.shot.query;
    const qx = x + (q.x + HALF) * unit;
    const qy = y + 16 + (HALF - q.y) * unit;
    ctx.strokeStyle = colors.query;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(qx - 4, qy);
    ctx.lineTo(qx + 4, qy);
    ctx.moveTo(qx, qy - 4);
    ctx.lineTo(qx, qy + 4);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private descent(box: Box, p: DetailPaint, g: GraphPart): void {
    const { ctx, colors } = this.sheet;
    const { vectors, query, truth } = p.shot;
    if (box.h < DESCENT) return;
    const narrow = box.w < 150;
    ctx.save();
    ctx.translate(box.x, box.y);
    this.head(box, narrow ? "Distance to query" : "Distance to the query", narrow ? "" : "step by step", HEAD, p.focus.has("route"));
    const top = 22;
    const bottom = box.h - 18;
    const at = g.seen.map((s) => measured("euclidean", vectors, s.node, query));
    const most = at.reduce((a, b) => Math.max(a, b), 1);
    const x = (d: number): number => 2 + (d / most) * (box.w - 6);
    const y = (i: number): number => top + (i / Math.max(1, g.seen.length - 1)) * (bottom - top);
    const tenth = truth[truth.length - 1]!.d;
    ctx.strokeStyle = colors.lineStrong;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0.5, top - 4);
    ctx.lineTo(0.5, bottom + 4);
    ctx.stroke();
    ctx.strokeStyle = colors.query;
    ctx.setLineDash([2, 4]);
    ctx.globalAlpha = lit(p.focus, "true", "route");
    ctx.beginPath();
    ctx.moveTo(x(tenth), top - 4);
    ctx.lineTo(x(tenth), bottom + 4);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    this.sheet.text(narrow ? "10th nearest" : "10th true neighbour", 0, box.h - 2, colors.query);
    const shown = p.progress >= 1 ? g.seen.length : Math.floor(p.progress * g.seen.length);
    ctx.globalAlpha = lit(p.focus, "route");
    ctx.strokeStyle = colors.text;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    let first = true;
    for (const w of g.walk) {
      if (w.at > shown) break;
      const d = measured("euclidean", vectors, w.node, query);
      const i = Math.max(0, w.at - 1);
      if (first) ctx.moveTo(x(d), y(i));
      else ctx.lineTo(x(d), y(i));
      first = false;
    }
    ctx.stroke();
    ctx.globalAlpha = lit(p.focus, "compared", "route");
    const true10 = new Set(truth.map((h) => h.id));
    for (let i = 0; i < shown; i++) {
      const hit = true10.has(g.seen[i]!.node);
      ctx.fillStyle = hit ? colors.query : colors.compared;
      this.sheet.dot(x(at[i]!), y(i), hit ? 2.7 : 1.7);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  private codes(box: Box, p: DetailPaint): void {
    const { ctx, colors } = this.sheet;
    const { shot } = p;
    const { z, ranked, rescored } = shot.codes!;
    const narrow = box.w < 150;
    const cell = Math.min(6.5, box.w / 32);
    const bits = (label: string, count: number, y: number, tone: string, on: number): void => {
      this.sheet.text(label, 0, y + HEAD, colors.text, "left", "strong");
      this.sheet.text(`${count} bits`, box.w, y + HEAD, colors.muted, "right", "mono");
      ctx.globalAlpha = on;
      for (let i = 0; i < 64; i++) {
        const x = (i % 32) * cell;
        const by = y + 18 + Math.floor(i / 32) * cell;
        ctx.fillStyle = i < count ? tone : colors.lineStrong;
        ctx.globalAlpha = i < count ? on : 0.45 * on;
        ctx.fillRect(x, by, cell - (narrow ? 1 : 1.6), cell - (narrow ? 1 : 1.6));
      }
      ctx.globalAlpha = 1;
    };
    const block = 18 + cell * 2 + (narrow ? 8 : 14);
    bits(narrow ? "Vector" : "Full vector", 64, 0, colors.text, lit(p.focus, "codes"));
    bits("Code", z.bits, block, colors.code, lit(p.focus, "codes"));
    const top = block * 2;
    this.head(box, narrow ? "Nearest by code" : "Nearest first, by code", "", top + HEAD, p.focus.has("ranking"));
    const from = top + 20;
    const across = 10;
    const pitch = box.w / across;
    const rows = Math.floor((box.h - from - 18) / pitch);
    const found = new Set(shot.hits.map((h) => h.id));
    const truth = new Set(shot.truth.map((h) => h.id));
    const settled = p.progress >= 1;
    const reached = settled ? rescored : Math.floor(p.progress * rescored);
    const shown = rows * across;
    for (let i = 0; i < shown; i++) {
      const id = ranked[i]!;
      const x = (i % across) * pitch + pitch / 2;
      const y = from + Math.floor(i / across) * pitch + pitch / 2;
      ctx.fillStyle = i < reached ? colors.compared : colors.muted;
      ctx.globalAlpha = (i < reached ? 1 : 0.45) * lit(p.focus, "ranking", ...(i < rescored ? ["rescored", "compared"] : []));
      this.sheet.dot(x, y, pitch * 0.17);
      if (settled && found.has(id)) {
        ctx.fillStyle = colors.query;
        ctx.globalAlpha = lit(p.focus, "ranking", "returned");
        this.sheet.dot(x, y, pitch * 0.23);
      }
      if (truth.has(id)) {
        const gone = settled && !found.has(id);
        ctx.strokeStyle = gone ? colors.missed : colors.text;
        ctx.lineWidth = gone ? 1.6 : 1.2;
        ctx.globalAlpha = lit(p.focus, "ranking", "true", ...(gone ? ["missed"] : []));
        ctx.setLineDash(gone ? [2.5, 2] : []);
        this.sheet.ring(x, y, pitch * 0.38);
        ctx.setLineDash([]);
      }
    }
    ctx.globalAlpha = 1;
    if (rescored) {
      const y = Math.round(from + (rescored / across) * pitch) + 0.5;
      ctx.strokeStyle = colors.compared;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(box.w, y);
      ctx.stroke();
    }
    const beyond = shot.truth.filter((h) => ranked.indexOf(h.id) >= shown).length;
    if (beyond || !narrow) this.sheet.text(narrow ? `${beyond} further down` : `True neighbours further down: ${beyond}`, 0, box.h - 2, beyond ? colors.missed : colors.muted);
  }

  private field(box: Box, p: DetailPaint): void {
    const { ctx, colors } = this.sheet;
    const { shot } = p;
    const narrow = box.w < 150;
    const total = shot.vectors.count;
    const top = 20;
    const foot = 18;
    let pitch = 12;
    while (Math.floor(box.w / pitch) * Math.floor((box.h - top - foot) / pitch) < total) pitch *= 0.99;
    const across = Math.floor(box.w / pitch);
    const step = box.w / across;
    this.head(box, narrow ? "In order" : "Compared, in order", "", HEAD, p.focus.has("compared"));
    const found = new Set(shot.hits.map((h) => h.id));
    const truth = new Set(shot.truth.map((h) => h.id));
    const settled = p.progress >= 1;
    const shown = settled ? shot.order.length : Math.floor(p.progress * shot.order.length);
    for (let i = 0; i < total; i++) {
      const x = (i % across) * step + step / 2;
      const y = top + Math.floor(i / across) * pitch + pitch / 2;
      if (i >= shown) {
        ctx.fillStyle = colors.lineStrong;
        ctx.globalAlpha = 0.55 * lit(p.focus, "compared");
        this.sheet.dot(x, y, pitch * 0.11);
        continue;
      }
      const id = shot.order[i]!;
      const yes = shot.allowed ? shot.allowed[id] === 1 : !shot.deleted?.[id];
      ctx.globalAlpha = lit(p.focus, "compared", ...(yes ? ["matches"] : ["deleted"]));
      if (settled && found.has(id)) {
        ctx.fillStyle = colors.query;
        this.sheet.dot(x, y, pitch * 0.42);
      } else if (yes) {
        ctx.fillStyle = colors.compared;
        this.sheet.dot(x, y, pitch * 0.32);
      } else {
        ctx.strokeStyle = colors.compared;
        ctx.globalAlpha *= 0.65;
        ctx.lineWidth = 0.8;
        this.sheet.ring(x, y, pitch * 0.24);
      }
      if (truth.has(id) && settled && !found.has(id)) {
        ctx.strokeStyle = colors.missed;
        ctx.lineWidth = 1.4;
        this.sheet.ring(x, y, pitch * 0.48);
      }
    }
    ctx.globalAlpha = 1;
    const value = `${shot.order.length.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`;
    this.sheet.text(narrow ? value : `${value} vectors`, 0, box.h - 2, colors.muted);
  }
}

function sheetLabel(sheet: Sheet, label: string, value: string, w: number, y: number, narrow: boolean): void {
  const { colors } = sheet;
  sheet.text(label, 0, y, colors.text);
  sheet.text(narrow ? value : `nearest ${value}`, w, y, colors.muted, "right", narrow ? "mono" : "sans");
}
