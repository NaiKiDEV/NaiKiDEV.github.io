import { easeOut, linear, span } from "../../../shaders/motion.ts";
import type { Scene as GpuScene } from "../../../shaders/scene.ts";
import { inside, type Box, type Sheet } from "../../../shaders/sheet.ts";
import { compose, indexOf, sharedReads } from "../../layout.ts";
import { dotField } from "../dots.ts";
import { PAST, repeatRuns } from "../history.ts";
import { idRows, inset, legend, sizeRows, title, type Draw, type Scene } from "../kit.ts";

const COLS = 16;
const ACROSS = 8;

interface Frames {
  readonly pitch: number;
  readonly bottom: number;
  readonly plot: Box;
  block(group: number): Box;
}

function frames(d: Draw): Frames {
  const { area } = d;
  const { dpr } = d.surface;
  const down = Math.ceil(d.count / ACROSS);
  const rows = Math.ceil(d.lanes / COLS);
  const across = area.w / ACROSS;
  const room = (area.h * (d.phone ? 0.62 : 0.58)) / down - (d.phone ? 16 : 19);
  const pitch = Math.max(1, Math.floor(Math.min((across - (d.phone ? 5 : 12)) / COLS, room / rows) * dpr)) / dpr;
  const step = pitch * rows + (d.phone ? 16 : 19);
  const bottom = area.y + down * step;
  const top = bottom + (d.phone ? 21 : 28);
  return {
    pitch,
    bottom,
    plot: { x: area.x + 34, y: top, w: area.w - 34, h: area.y + area.h - top - 4 },
    block: (g) => ({ x: area.x + 2.5 + (g % ACROSS) * ((area.w - pitch * COLS - 5) / (ACROSS - 1)), y: area.y + 2.5 + Math.floor(g / ACROSS) * step, w: pitch * COLS, h: pitch * rows }),
  };
}

export function counterScene(gpu: GpuScene): Scene {
  let past: number[] = [];

  function plot(sheet: Sheet, b: Box, d: Draw): void {
    const reads = d.live ? d.read!.reads(d.group) : null;
    const name = `Value each invocation of workgroup ${d.group[0]} read`;
    title(sheet, b.x - 34, b.y - (d.phone ? 19 : 22), d.phone ? `Value read, workgroup ${d.group[0]}` : name);
    sheet.frame(b, { tone: "line-strong" });
    const top = reads ? 2 ** Math.max(3, Math.ceil(Math.log2(Math.max(...reads) + 1))) : d.lanes;
    for (const v of [0, top / 2, top]) sheet.text(String(v), b.x - 6, b.y + b.h * (1 - v / top), { mono: true, tone: "muted", align: "right", base: v === 0 ? "bottom" : v === top ? "top" : "middle" });
    if (!reads) {
      if (d.live) sheet.text("No counter update to follow in this shader.", b.x + 10, b.y + 20, { tone: "muted" });
      return;
    }
    const shared = sharedReads(reads);
    const x = (i: number): number => b.x + ((i + 0.5) / d.lanes) * b.w;
    const y = (v: number): number => b.y + 3 + (1 - (v + 0.5) / top) * (b.h - 6);
    const shown = d.motion.get("reads", 1) * d.lanes;
    const r = Math.min(1.8, (b.w / d.lanes) * 0.75);
    for (let i = 0; i < shown; i++) {
      if (shared[i]) sheet.ring(x(i), y(reads[i]!), r, { tone: "coral", width: 0.9 });
      else sheet.dot(x(i), y(reads[i]!), r, "sand");
    }
    if (d.index >= shown) return;
    const v = reads[d.index]!;
    const at = [x(d.index), y(v)] as const;
    sheet.line([[at[0], b.y + b.h], at, [b.x, at[1]]], { tone: "cyan", alpha: 0.7 });
    sheet.ring(at[0], at[1], 4.5, { tone: "cyan", width: 1.75 });
    const others = reads.reduce((n, o) => n + (o === v ? 1 : 0), 0) - 1;
    const text = `read ${v}${others ? `, and so did ${others} ${others === 1 ? "other" : "others"}` : ", and no other did"}`;
    const wide = sheet.measure(text);
    const covered = (left: boolean, baseline: number): number => {
      const x0 = left ? at[0] - 10 - wide : at[0] + 10;
      if (x0 < b.x || x0 + wide > b.x + b.w || baseline - 11 < b.y || baseline + 3 > b.y + b.h) return Infinity;
      return reads.reduce((n, o, i) => n + (x(i) > x0 - 3 && x(i) < x0 + wide + 3 && y(o) > baseline - 12 && y(o) < baseline + 5 ? 1 : 0), 0);
    };
    const places = [false, true].flatMap((left) => [at[1] - 7, at[1] + 17, at[1] - 22].map((baseline) => ({ left, baseline, covered: covered(left, baseline) })));
    const place = places.reduce((best, p) => (p.covered < best.covered ? p : best));
    sheet.text(text, at[0] + (place.left ? -10 : 10), place.baseline, { back: true, align: place.left ? "right" : "left" });
  }

  return {
    detail: "Runs",
    place: "aside",
    moves: true,
    picture: (d) => {
      const h = d.phone ? 66 : 112;
      return { x: d.aside.x, y: d.aside.y + 20, w: d.aside.w, h };
    },
    enter(m) {
      m.go("count", 1, 1100, { from: 0, ease: easeOut });
      m.go("reads", 1, 900, { from: 0, delay: 1000, ease: linear });
    },
    async collect(program, groups, ran) {
      if (!ran) return;
      past = await repeatRuns(gpu, program, groups, program.scene.compute!.dispatch[0]);
    },
    paint(sheet, d) {
      const f = frames(d);
      const totals = d.live ? new Uint32Array(d.read!.cells) : null;
      let sum = 0;
      for (let g = 0; totals && g < d.count; g++) sum += Math.min(totals[g]!, d.lanes);
      const all = d.count * d.lanes;
      title(sheet, d.area.x, 0, d.phone ? "Counted" : "Increments counted by each workgroup", totals ? `${sum.toLocaleString("en-US")} of ${all.toLocaleString("en-US")}` : "");
      const t = d.motion.get("count", 1);
      for (let g = 0; g < d.count; g++) {
        const cell = f.block(g);
        const field = { x: cell.x, y: cell.y, cols: COLS, pitch: f.pitch };
        if (totals) {
          const lost = d.lanes - Math.min(d.lanes, totals[g]!);
          const from = d.lanes - Math.round(d.lanes * t);
          dotField(sheet, field, from, lost, "coral", true);
          dotField(sheet, field, Math.max(from, lost), d.lanes, "sand");
        }
        const own = g === d.group[0];
        const lit = d.focus.has("workgroups") || (own && d.focus.has("storage"));
        if (own || lit) sheet.frame(inset(cell, -2.5), { tone: lit ? "cyan" : "text", width: 1.5 });
        if (totals) sheet.text(String(totals[g]), cell.x + cell.w / 2, cell.y + cell.h + (d.phone ? 12 : 13), { mono: true, align: "center", tone: own ? "text" : "muted" });
      }
      plot(sheet, f.plot, d);
      legend(sheet, d, [
        { mark: "dot", tone: "sand", text: d.phone ? "counted" : "increment counted" },
        { mark: "ring", tone: "coral", text: d.phone ? "lost" : "lost, or read the same value as another" },
        { mark: "frame", tone: "text", text: "picked" },
      ]);
    },
    aside(sheet, box, d) {
      const b = this.picture(d);
      title(sheet, box.x, box.y, "Drawn totals", d.phone ? "" : `one bar per workgroup, up to ${d.lanes}`);
      sheet.frame(b, { tone: "line" });
      const own = { x: b.x + b.w * (0.08 + (d.group[0] / d.count) * 0.84), y: b.y + b.h * 0.08, w: (b.w * 0.84 * 0.8) / d.count, h: b.h * 0.84 };
      sheet.frame(own, { tone: "text", width: 1.5 });
      const all = d.count * d.lanes;
      const top = b.y + b.h + (d.phone ? 10 : 20);
      title(sheet, box.x, top, `${PAST} more runs`, `counted, of ${all.toLocaleString("en-US")}`);
      if (!d.live) return;
      const row = (box.y + box.h - top - 24) / PAST;
      past.forEach((n, i) => {
        const y = top + 24 + (i + 0.5) * row;
        const w = box.w - 60;
        sheet.line([[box.x, y], [box.x + w, y]], { tone: "line-strong", dash: [1.5, 3.5] });
        const t = easeOut(span(d.motion.get("count", 1), i / PAST / 2, 0.5 + i / PAST / 2));
        sheet.line([[box.x, y], [box.x + (n / all) * w * t, y]], { tone: "sand", width: 4 });
        sheet.text(n.toLocaleString("en-US"), box.x + box.w, y, { mono: true, align: "right", base: "middle" });
      });
    },
    hit(d, x, y) {
      const f = frames(d);
      for (let g = 0; g < d.count; g++) if (inside(inset(f.block(g), -4), x, y)) return compose([g, 0, 0], d.local, d.size);
      if (!inside(f.plot, x, y)) return null;
      return compose(d.group, [Math.floor(((x - f.plot.x) / f.plot.w) * d.lanes), 0, 0], d.size);
    },
    step: (d, dx, dy) => [d.sel[0] + dx + dy * COLS, 0, 0],
    rows(d) {
      const r = d.read;
      const reads = r?.reads(d.group);
      const totals = r ? new Uint32Array(r.cells) : null;
      const own = totals?.[indexOf(d.group, d.dispatch)] ?? 0;
      const lit = d.focus.has("storage") ? { tone: "pick" as const } : {};
      return [
        ...sizeRows(d),
        ...idRows(d).filter((x) => x.label !== "local id"),
        { label: "value read", text: reads ? String(reads[d.index]).padStart(6) : "" },
        { label: "total", text: `${String(own).padStart(6)} of ${d.lanes}`, ...(own < d.lanes ? { tone: "bad" as const } : lit) },
        { label: "lost", text: String(Math.max(0, d.lanes - own)).padStart(6) },
      ];
    },
    label(d) {
      const totals = d.read ? new Uint32Array(d.read.cells) : null;
      return `Each of ${d.count} workgroups adds one ${d.lanes} times, and workgroup ${d.group[0]} counted ${totals?.[d.group[0]] ?? 0}`;
    },
  };
}
