import { easeInOut, linear, span } from "../../../shaders/motion.ts";
import { inside, type Box, type Sheet } from "../../../shaders/sheet.ts";
import { values as inputs } from "../../data.ts";
import { compose, foldPath, foldWidths } from "../../layout.ts";
import { idRows, legend, memoryRows, sizeRows, strips, title, type Draw, type Scene } from "../kit.ts";

function frames(d: Draw, levels: number): { bars: Box; barRow: number; nodes: Box; nodeRow: number; first: number; across: number } {
  const across = d.phone ? 8 : 16;
  const first = levels - Math.log2(across) - 1;
  const { area } = d;
  const label = d.phone ? 0 : 66;
  const barRow = d.phone ? 15 : 33;
  const wedge = d.phone ? 8 : 20;
  const bars = { x: area.x + label, y: area.y, w: area.w - label, h: barRow * (first + 1) };
  const top = bars.y + bars.h + wedge;
  const nodes = { x: bars.x, y: top, w: bars.w, h: area.y + area.h - top };
  return { bars, barRow, nodes, nodeRow: nodes.h / (levels - first), first, across };
}

function expected(d: Draw, group: number): number {
  const data = inputs();
  let sum = 0;
  for (let i = group * d.lanes; i < Math.min(data.length, (group + 1) * d.lanes); i++) sum += data[i]!;
  return sum;
}

export function foldScene(): Scene {
  function tree(sheet: Sheet, d: Draw, rows: readonly (readonly number[])[]): void {
    const widths = foldWidths(d.lanes);
    const f = frames(d, rows.length);
    const path = foldPath(d.index, d.lanes);
    const t = d.motion.get("fold", 1) * (rows.length - 1);
    const slot = f.bars.w / d.lanes;
    const lit = d.focus.has("memory");
    if (lit) sheet.frame({ x: f.bars.x - 4, y: f.bars.y - 2, w: f.bars.w + 4, h: f.nodes.y + f.nodes.h - f.bars.y }, { tone: "cyan", width: 1.5 });
    rows.slice(0, f.first + 1).forEach((row, k) => {
      const w = widths[k]!;
      const y = f.bars.y + (k + 1) * f.barRow - 5;
      const h = f.barRow - 9;
      const peak = Math.max(1, ...row.slice(0, w));
      const seen = k === 0 ? 1 : span(t, k - 0.45, k);
      sheet.line([[f.bars.x, y + 0.5], [f.bars.x + f.bars.w, y + 0.5]], { tone: "line-strong" });
      if (!d.phone) sheet.text(k === 0 ? "256 values" : `${w} sums`, d.area.x, y - 1, { tone: "muted", alpha: seen });
      if (!seen) return;
      const fold = easeInOut(span(t, k, k + 0.6));
      for (let i = 0; i < w; i++) {
        const tall = (row[i]! / peak) * h * seen;
        const second = i >= w / 2;
        const x = f.bars.x + i * slot;
        const own = i === path[k] || (k < rows.length - 1 && i === path[k + 1]! + widths[k + 1]!) || (k < rows.length - 1 && i === path[k + 1]);
        sheet.block({ x, y: y - tall, w: Math.max(0.8, slot - 0.8), h: tall }, own ? "cyan" : second ? "blue" : "sand", own ? 1 : 0.9);
        if (second && fold > 0 && fold < 1) sheet.block({ x: x - fold * (w / 2) * slot, y: y - tall + fold * f.barRow * 0.6, w: Math.max(0.8, slot - 0.8), h: tall }, "blue", 0.5);
      }
    });
    const zoomed = span(t, f.first - 0.2, f.first + 0.2);
    const edge = f.bars.y + f.bars.h - 4;
    if (zoomed > 0) sheet.fill([[f.bars.x, edge], [f.bars.x + f.across * slot, edge], [f.nodes.x + f.nodes.w, f.nodes.y - 1], [f.nodes.x, f.nodes.y - 1]], "text", 0.07 * zoomed);
    const cell = f.nodes.w / f.across;
    const box = Math.min(20, f.nodeRow * 0.62);
    const at = (k: number, i: number): [number, number] => [f.nodes.x + (i + (f.across - widths[k]!) / 2 + 0.5) * cell, f.nodes.y + (k - f.first) * f.nodeRow + box / 2 + 1];
    rows.slice(f.first).forEach((row, n) => {
      const k = f.first + n;
      const w = widths[k]!;
      const seen = n === 0 ? zoomed : span(t, k - 0.4, k);
      if (!seen) return;
      const half = w / 2;
      if (k < rows.length - 1) {
        const drawn = easeInOut(span(t, k, k + 0.6));
        for (let i = 0; drawn > 0 && i < w; i++) {
          const [x, y] = at(k, i);
          const to = at(k + 1, i % half);
          const own = i % half === path[k + 1];
          const from: [number, number] = [x, y + box / 2];
          const end: [number, number] = [to[0], to[1] - box / 2];
          sheet.line([from, [from[0] + (end[0] - from[0]) * drawn, from[1] + (end[1] - from[1]) * drawn]], { tone: own ? "cyan" : i >= half ? "blue" : "sand", alpha: own ? 1 : 0.6, width: own ? 1.75 : 1 });
        }
      }
      if (!d.phone) sheet.text(w === 1 ? "1 total" : `${w} sums`, d.area.x, at(k, 0)[1] + 4, { tone: "muted", alpha: seen });
      for (let i = 0; i < w; i++) {
        const [x, y] = at(k, i);
        const own = i === path[k] || (k < rows.length - 1 && i % half === path[k + 1]);
        const b = { x: x - cell / 2 + (d.phone ? 1.5 : 3), y: y - box / 2, w: cell - (d.phone ? 3 : 6), h: box };
        sheet.block(b, "bg", 1);
        sheet.frame(b, { tone: own ? "cyan" : i >= half && w > 1 ? "blue" : "sand", alpha: seen, width: own ? 1.5 : 1 });
        sheet.text(String(row[i]), x, y + 0.5, { mono: true, align: "center", base: "middle", alpha: seen, tone: own ? "cyan" : "text" });
      }
    });
  }

  return {
    detail: "Totals",
    place: "aside",
    moves: true,
    picture: (d) => ({ x: d.aside.x, y: d.aside.y + 20, w: d.aside.w, h: Math.min(d.aside.h - 60, 224) }),
    enter(m) {
      m.go("fold", 1, 3600, { from: 0, delay: 300, ease: linear });
    },
    paint(sheet, d) {
      const rows = d.live ? memoryRows(d) : null;
      title(sheet, d.area.x, 0, "Workgroup memory", `workgroup ${d.group[0]}${rows && !d.phone ? `, after each of ${rows.length} barriers` : ""}`);
      if (rows && rows[0]!.length === d.lanes && rows.length === foldWidths(d.lanes).length) tree(sheet, d, rows);
      else if (rows) strips(sheet, d.area, rows, d.index);
      else if (d.live) sheet.text("No workgroup memory to read in this shader.", d.area.x, d.area.y + 16, { tone: "muted" });
      legend(sheet, d, [
        { mark: "fill", tone: "sand", text: "first half" },
        { mark: "fill", tone: "blue", text: d.phone ? "second, added to it" : "second half, added to the first" },
        { mark: "fill", tone: "cyan", text: d.phone ? "path" : `path of invocation ${d.index}'s value` },
      ]);
    },
    aside(sheet, box, d) {
      const b = this.picture(d);
      title(sheet, box.x, box.y, "Drawn totals", `${d.count} workgroups`);
      sheet.frame(b, { tone: d.focus.has("storage") ? "cyan" : "line" });
      const totals = d.live ? new Uint32Array(d.read!.cells) : null;
      for (let g = 0; g < d.count; g++) {
        const x = b.x + b.w * (0.08 + (g / d.count) * 0.84);
        const w = (b.w * 0.84 * 0.8) / d.count;
        const own = g === d.group[0];
        if (own) sheet.frame({ x, y: b.y + b.h * 0.08, w, h: b.h * 0.84 }, { tone: "text", width: 1.5 });
        if (totals && own) sheet.text(String(totals[g]), x + w / 2, b.y + b.h + 15, { mono: true, size: 11, align: "center" });
      }
    },
    hit(d, x, y) {
      const rows = d.live ? memoryRows(d) : null;
      if (!rows || rows.length !== foldWidths(d.lanes).length) return null;
      const f = frames(d, rows.length);
      const at = (b: Box, n: number): number => Math.floor(((x - b.x) / b.w) * n);
      const w = f.across / 2 ** Math.floor((y - f.nodes.y) / f.nodeRow);
      const slot = inside(f.bars, x, y) ? at(f.bars, d.lanes) : inside(f.nodes, x, y) ? at(f.nodes, f.across) - Math.floor((f.across - w) / 2) : -1;
      return slot < 0 || (y >= f.nodes.y && slot >= w) ? null : compose(d.group, [slot, 0, 0], d.size);
    },
    asideHit(d, _box, x, y) {
      const b = this.picture(d);
      const g = Math.floor((((x - b.x) / b.w - 0.08) / 0.84) * d.count);
      return y >= b.y && y < b.y + b.h + 20 && g >= 0 && g < d.count ? compose([g, 0, 0], d.local, d.size) : null;
    },
    step: (d, dx, dy) => [d.sel[0] + dx + dy * 16, 0, 0],
    rows(d) {
      const rows = memoryRows(d);
      const total = d.read ? new Uint32Array(d.read.cells)[d.group[0]] : undefined;
      const lit = d.focus.has("storage") ? { tone: "pick" as const } : {};
      return [
        ...sizeRows(d),
        ...idRows(d).filter((r) => r.label !== "local id"),
        { label: "loaded", text: rows ? String(rows[0]![d.index]).padStart(6) : "", ...(d.focus.has("memory") ? { tone: "pick" as const } : {}) },
        { label: "steps", text: rows ? String(rows.length - 1).padStart(6) : "" },
        { label: "total", text: total === undefined ? "" : String(total).padStart(6), ...lit },
        { label: "expected", text: String(expected(d, d.group[0])).padStart(6) },
      ];
    },
    label: (d) => `Workgroup ${d.group[0]} adds ${d.lanes} values as a tree in ${Math.log2(d.lanes)} steps, total ${d.read ? new Uint32Array(d.read.cells)[d.group[0]] : 0}`,
  };
}

