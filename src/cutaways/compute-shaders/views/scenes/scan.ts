import { easeInOut, linear, span } from "../../../shaders/motion.ts";
import { inside, type Box, type Sheet } from "../../../shaders/sheet.ts";
import { values as inputs } from "../../data.ts";
import { compact, compose, scanOffsets, scanSpan } from "../../layout.ts";
import { idRows, legend, memoryRows, sizeRows, strips, title, type Draw, type Scene } from "../kit.ts";

const KEEP_OVER = 5;

interface Frames {
  readonly grid: Box;
  readonly cols: number;
  readonly first: number;
  readonly row: number;
}

function frames(d: Draw, levels: number): Frames {
  const cols = d.phone ? 8 : 16;
  const label = d.phone ? 50 : 66;
  const grid = { x: d.area.x + label, y: d.area.y, w: d.area.w - label, h: d.area.h };
  return { grid, cols, first: Math.floor(d.index / cols) * cols, row: grid.h / levels };
}

export function scanScene(): Scene {
  function table(sheet: Sheet, d: Draw, rows: readonly (readonly number[])[]): void {
    const offsets = scanOffsets(d.lanes);
    const f = frames(d, offsets.length + 1);
    const cell = f.grid.w / f.cols;
    const t = d.motion.get("scan", 1) * offsets.length;
    const x = (i: number): number => f.grid.x + (i - f.first + 0.5) * cell;
    const y = (k: number): number => f.grid.y + (k + 0.5) * f.row;
    const tall = Math.min(19, f.row * 0.62);
    const own = d.index;
    if (d.focus.has("memory")) sheet.frame({ x: f.grid.x - 3, y: f.grid.y, w: f.grid.w + 3, h: f.grid.h }, { tone: "cyan", width: 1.5 });
    offsets.forEach((offset, n) => {
      const k = n + 1;
      const drawn = easeInOut(span(t, n + 0.05, n + 0.6));
      if (drawn <= 0) return;
      sheet.clip({ x: f.grid.x - 4, y: f.grid.y, w: f.grid.w + 4, h: f.grid.h }, () => {
        for (let i = f.first; i < f.first + f.cols; i++) {
          if (i < offset) continue;
          const a: [number, number] = [x(i - offset), y(n) + tall / 2];
          const b: [number, number] = [x(i), y(k) - tall / 2 - 1];
          const end: [number, number] = [a[0] + (b[0] - a[0]) * drawn, a[1] + (b[1] - a[1]) * drawn];
          const mine = i === own;
          sheet.line([a, end], { tone: mine ? "cyan" : "blue", alpha: mine ? 1 : 0.5, width: mine ? 1.75 : 1 });
          if (drawn > 0.95) sheet.head(b[0], b[1], Math.atan2(b[1] - a[1], b[0] - a[0]), 5, mine ? "cyan" : "blue", mine ? 1 : 0.6);
        }
      });
    });
    rows.forEach((row, k) => {
      const seen = k === 0 ? 1 : span(t, k - 0.4, k - 0.1);
      sheet.text(k === 0 ? "values" : `${offsets[k - 1]} back`, d.area.x, y(k) + 4, { tone: "muted", alpha: seen });
      if (!seen) return;
      for (let i = f.first; i < f.first + f.cols; i++) {
        const b = { x: x(i) - cell / 2 + (d.phone ? 1.5 : 3), y: y(k) - tall / 2, w: cell - (d.phone ? 3 : 6), h: tall };
        const done = i < 2 ** k;
        sheet.block(b, "bg");
        sheet.frame(b, { tone: i === own ? "cyan" : done ? "sand" : "line-strong", alpha: seen, width: i === own ? 1.5 : 1 });
        sheet.text(String(row[i]), x(i), y(k) + 0.5, { mono: true, align: "center", base: "middle", tone: i === own ? "cyan" : "text", alpha: seen });
      }
      const [from, to] = scanSpan(own, k);
      const left = Math.max(f.first, from);
      const under = y(k) + tall / 2 + 3;
      sheet.line([[x(left) - cell / 2 + 3 - (from < f.first ? 6 : 0), under], [x(to) + cell / 2 - 3, under]], { tone: "cyan", width: 2, alpha: seen });
    });
  }

  return {
    detail: "Blocks",
    place: "aside",
    moves: true,
    picture: (d) => ({ x: d.aside.x, y: d.aside.y + 20, w: d.aside.w, h: d.phone ? 74 : 112 }),
    enter(m) {
      m.go("scan", 1, 3600, { from: 0, delay: 300, ease: linear });
    },
    paint(sheet, d) {
      const all = d.live ? memoryRows(d) : null;
      const levels = scanOffsets(d.lanes).length + 1;
      const rows = all && all[0]!.length === d.lanes && all.length === levels * 2 - 1 ? all.filter((_, i) => i % 2 === 0) : null;
      const f = frames(d, levels);
      title(sheet, d.area.x, 0, "Workgroup memory", `workgroup ${d.group[0]}, elements ${f.first} to ${f.first + f.cols - 1}`);
      if (rows) table(sheet, d, rows);
      else if (all) strips(sheet, d.area, all, d.index);
      else if (d.live) sheet.text("No workgroup memory to read in this shader.", d.area.x, d.area.y + 16, { tone: "muted" });
      legend(sheet, d, [
        { mark: "line", tone: "blue", text: d.phone ? "read" : "read from the step before" },
        { mark: "frame", tone: "sand", text: d.phone ? "finished" : "sum finished" },
        { mark: "line", tone: "cyan", text: d.phone ? "summed so far" : `elements summed into ${d.index} so far` },
      ]);
    },
    aside(sheet, box, d) {
      const b = this.picture(d);
      title(sheet, box.x, box.y, "Drawn sums", `${d.count} blocks of ${d.lanes}`);
      sheet.frame(b, { tone: d.focus.has("storage") ? "cyan" : "line" });
      const x0 = b.x + b.w * 0.08;
      const w = b.w * 0.84;
      for (let g = 1; g < d.count; g++) sheet.line([[x0 + (g / d.count) * w, b.y + b.h * 0.08], [x0 + (g / d.count) * w, b.y + b.h * 0.92]], { tone: "text", alpha: 0.7, dash: [2, 3] });
      const at = x0 + ((d.sel[0] + 0.5) / (d.count * d.lanes)) * w;
      sheet.line([[at, b.y + b.h * 0.08], [at, b.y + b.h * 0.92]], { tone: "cyan", width: 1.75 });
      const cols = d.phone ? 12 : 16;
      const top = b.y + b.h + (d.phone ? 8 : 18);
      const first = d.group[0] * d.lanes + Math.min(d.lanes - cols, Math.floor(d.index / cols) * cols);
      const own = Array.from(inputs().subarray(first, first + cols));
      const c = compact(own, KEEP_OVER);
      const label = 62;
      const cell = (box.w - label) / cols;
      const gap = (box.y + box.h - top - 24) / 4;
      title(sheet, box.x, top, "Stream compaction", d.phone ? "" : `${c.count} of ${cols} kept`);
      const y = (r: number): number => top + 24 + (r + 0.5) * gap;
      ["values", `over ${KEEP_OVER}`, "sum before", "output"].forEach((name, r) => sheet.text(name, box.x, y(r) + 4, { tone: "muted" }));
      const h = Math.min(18, gap - 4);
      own.forEach((v, i) => {
        const x = box.x + label + (i + 0.5) * cell;
        const kept = c.kept[i]!;
        if (kept) {
          const to = box.x + label + (c.place[i]! + 0.5) * cell;
          sheet.line([[x, y(2) + 7], [to, y(3) - h / 2]], { tone: "sand", alpha: 0.75 });
        }
        sheet.text(String(v), x, y(0), { mono: true, align: "center", base: "middle", tone: kept ? "text" : "muted" });
        sheet.text(kept ? "1" : "0", x, y(1), { mono: true, align: "center", base: "middle", tone: kept ? "sand" : "muted" });
        sheet.text(String(c.place[i]), x, y(2), { mono: true, align: "center", base: "middle", tone: kept ? "text" : "muted" });
      });
      own.forEach((v, i) => {
        if (!c.kept[i]) return;
        const x = box.x + label + (c.place[i]! + 0.5) * cell;
        const slot = { x: x - cell / 2 + 1.5, y: y(3) - h / 2, w: cell - 3, h };
        sheet.block(slot, "bg");
        sheet.frame(slot, { tone: "sand" });
        sheet.text(String(v), x, y(3) + 0.5, { mono: true, align: "center", base: "middle" });
      });
    },
    hit(d, x, y) {
      const f = frames(d, scanOffsets(d.lanes).length + 1);
      if (!inside(f.grid, x, y)) return null;
      return compose(d.group, [f.first + Math.floor(((x - f.grid.x) / f.grid.w) * f.cols), 0, 0], d.size);
    },
    asideHit(d, _box, x, y) {
      const b = this.picture(d);
      const u = ((x - b.x) / b.w - 0.08) / 0.84;
      return inside(b, x, y) && u >= 0 && u < 1 ? [Math.floor(u * d.count * d.lanes), 0, 0] : null;
    },
    step: (d, dx, dy) => [d.sel[0] + dx + dy * 16, 0, 0],
    rows(d) {
      const rows = memoryRows(d);
      const stored = d.read ? new Uint32Array(d.read.cells)[d.sel[0]] : undefined;
      const lit = d.focus.has("storage") ? { tone: "pick" as const } : {};
      const data = inputs();
      let sum = 0;
      for (let i = d.sel[0] - d.index; i <= d.sel[0]; i++) sum += data[i] ?? 0;
      return [
        ...sizeRows(d),
        ...idRows(d).filter((r) => r.label !== "local id"),
        { label: "loaded", text: rows ? String(rows[0]![d.index]).padStart(6) : "", ...(d.focus.has("memory") ? { tone: "pick" as const } : {}) },
        { label: "sum", text: stored === undefined ? "" : String(stored).padStart(6), ...lit },
        { label: "expected", text: String(sum).padStart(6) },
        { label: "exclusive", text: rows && stored !== undefined ? String(stored - rows[0]![d.index]!).padStart(6) : "" },
      ];
    },
    label: (d) => `Prefix sum of ${d.lanes} elements in ${scanOffsets(d.lanes).length} steps, each adding the value twice as far back as the step before`,
  };
}
