import type { Gpu } from "../../../shaders/gpu.ts";
import { easeOut, linear, span } from "../../../shaders/motion.ts";
import type { Program } from "../../../shaders/program.ts";
import type { Scene as GpuScene } from "../../../shaders/scene.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { compose, idleLanes, type Subgroup } from "../../layout.ts";
import { idRows, legend, sizeRows, texelRow, title, type Draw, type Scene } from "../kit.ts";
import { groupMap, halfFrame, laneGrid, laneHit, mapFrame, mapHit } from "../map.ts";
import { LaneTool, SIZES, type Branching, type Lanes } from "../lanes.ts";

const TRUE = 1;

export function lanesScene(gpu: Gpu, scene: GpuScene): Scene {
  const tool = new LaneTool(gpu, scene);
  let program: Program | null = null;
  let lanes: Lanes | null = null;

  function lane(sheet: Sheet, x: number, y: number, r: number, state: "a" | "b" | "idle" | "plain"): void {
    if (state === "idle") sheet.ring(x, y, r - 0.4, { tone: "coral", width: 0.9 });
    else sheet.dot(x, y, r, state === "b" ? "blue" : "sand");
  }

  function sizes(sheet: Sheet, b: Box, d: Draw): void {
    title(sheet, b.x, b.y - 22, "Subgroups in one workgroup", d.phone || !lanes?.sizes.length ? "" : `${lanes.sizes[0]!.groups[0]?.width ?? 0} lanes each on this GPU`);
    if (!lanes?.sizes.length) {
      if (lanes) sheet.text("This browser doesn't report subgroups.", b.x, b.y + 14, { tone: "muted" });
      return;
    }
    const label = d.phone ? 26 : 34;
    const most = Math.max(...lanes.sizes.map((s) => s.groups.reduce((n, g) => n + g.width, 0)));
    const gaps = Math.max(...lanes.sizes.map((s) => s.groups.length)) * 8;
    const pitch = (b.w - label - gaps - (d.phone ? 0 : 74)) / most;
    const row = b.h / SIZES.length;
    const shown = d.motion.get("fill", 1) * most;
    lanes.sizes.forEach((s, i) => {
      const y = b.y + (i + 0.5) * row;
      sheet.text(String(s.size), b.x + label - 10, y, { mono: true, align: "right", base: "middle" });
      let x = b.x + label;
      let n = 0;
      for (const g of s.groups) {
        sheet.frame({ x: x - 2, y: y - row * 0.36, w: g.width * pitch + 4, h: row * 0.72 }, { tone: "line-strong" });
        for (const l of g.lanes) {
          if (n++ < shown) lane(sheet, x + pitch / 2, y, Math.min(2.6, pitch * 0.4), l === null ? "idle" : "plain");
          x += pitch;
        }
        x += 8;
      }
      if (d.phone) return;
      const idle = idleLanes(s.groups);
      sheet.text(idle ? `${idle} idle` : "full", b.x + b.w, y, { align: "right", base: "middle", tone: idle ? "coral" : "muted" });
    });
  }

  function passes(sheet: Sheet, b: Box, d: Draw, v: Branching, slowest: number): void {
    title(sheet, b.x, b.y - 22, `Branch on ${v.label}`);
    const width = v.groups[0]?.width ?? 32;
    const label = 40;
    const pitch = (b.w - label) / width;
    const rows = v.groups.length * 2;
    const h = Math.min(24, (b.h - (d.phone ? 30 : 44)) / Math.max(4, rows));
    const t = d.motion.get("passes", 1) * rows;
    v.groups.forEach((g: Subgroup, k) => {
      const top = b.y + k * (h * 2 + (d.phone ? 5 : 10));
      const needed = [TRUE, 2].filter((side) => g.lanes.some((l, i) => l !== null && side === (g.sides[i] === TRUE ? TRUE : 2)));
      sheet.frame({ x: b.x + label - 3, y: top, w: b.w - label + 3, h: h * 2 }, { tone: "line-strong" });
      [TRUE, 2].forEach((side, r) => {
        const y = top + (r + 0.5) * h;
        const used = needed.includes(side);
        sheet.text(side === TRUE ? "if" : "else", b.x + label - 10, y, { mono: true, align: "right", base: "middle", tone: used ? "text" : "muted", alpha: used ? 1 : 0.6 });
        if (!used || t < k * 2 + r) return;
        g.lanes.forEach((l, i) => lane(sheet, b.x + label + (i + 0.5) * pitch, y, Math.min(3.2, pitch * 0.38), l !== null && (g.sides[i] === TRUE) === (side === TRUE) ? (side === TRUE ? "a" : "b") : "idle"));
      });
    });
    const y = Math.min(b.y + b.h - 8, b.y + v.groups.length * (h * 2 + 10) + 14);
    if (v.ms === null) {
      sheet.text("no GPU timer in this browser", b.x + label, y, { tone: "muted" });
      return;
    }
    const w = b.w - label - 62;
    const grow = easeOut(span(d.motion.get("passes", 1), 0.5, 1));
    sheet.text("time", b.x + label - 10, y, { align: "right", base: "middle", tone: "muted" });
    sheet.line([[b.x + label, y], [b.x + label + w, y]], { tone: "line-strong", dash: [1.5, 3.5] });
    sheet.line([[b.x + label, y], [b.x + label + (v.ms / slowest) * w * grow, y]], { tone: "text", width: 4 });
    sheet.text(`${v.ms.toFixed(3)} ms`, b.x + b.w, y, { mono: true, align: "right", base: "middle" });
  }

  return {
    detail: "Result",
    place: "aside",
    moves: true,
    picture: (d) => d.phone ? mapFrame(d.aside, (d.aside.w - 14) / 2) : halfFrame(d.aside),
    enter(m) {
      m.go("fill", 1, 900, { from: 0, ease: linear });
      m.go("passes", 1, 1600, { from: 0, delay: 800, ease: linear });
    },
    async prepare(next) {
      program = next;
      lanes = null;
      const found = await tool.measure(next);
      if (program === next) lanes = found;
    },
    paint(sheet, d) {
      const { area } = d;
      const branches = lanes?.branches ?? [];
      const h = area.h * 0.44;
      sizes(sheet, { x: area.x, y: area.y, w: area.w, h }, d);
      const top = area.y + h + (d.phone ? 26 : 40);
      const box = { x: area.x, y: top, w: area.w, h: area.y + area.h - top };
      const slowest = Math.max(0.001, ...branches.map((b) => b.ms ?? 0));
      const n = Math.max(1, branches.length);
      const gap = d.phone ? 14 : 34;
      const w = (box.w - gap * (n - 1)) / n;
      if (d.phone) {
        const own = branches[0];
        const other = branches[1];
        [own, other].forEach((v, i) => v && passes(sheet, { x: box.x + i * (w + gap), y: box.y, w, h: box.h }, d, v, slowest));
      } else branches.forEach((v, i) => passes(sheet, { x: box.x + i * (w + gap), y: box.y, w, h: box.h }, d, v, slowest));
      legend(sheet, d, [
        { mark: "dot", tone: "sand", text: d.phone ? "running" : "lane running" },
        { mark: "dot", tone: "blue", text: d.phone ? "in else" : "running the else side" },
        { mark: "ring", tone: "coral", text: "idle" },
      ]);
    },
    aside(sheet, box, d) {
      const f = this.picture(d);
      groupMap(sheet, d, f, "Drawn result");
      const w = { ...f, x: f.x + f.w + (d.phone ? 14 : 18) };
      const own = lanes?.branches[0]?.groups ?? [];
      title(sheet, w.x, box.y, `Workgroup ${d.group[0]}, ${d.group[1]}`, "", w.w);
      sheet.frame(w, { tone: "line" });
      const side = new Map<number, number>();
      own.forEach((g) => g.lanes.forEach((l, i) => l !== null && side.set(l, g.sides[i]!)));
      laneGrid(sheet, d, w, (cell, i) => {
        if (side.size) sheet.dot(cell.x + cell.w / 2, cell.y + cell.h / 2, Math.min(5, cell.w * 0.26), side.get(i) === TRUE ? "sand" : "blue");
      });
      if (own.length > 1 && own.every((g, k) => g.first === k * g.width)) {
        for (let k = 1; k < own.length; k++) {
          const y = w.y + ((k * own[0]!.width) / d.lanes) * w.h;
          sheet.line([[w.x, y], [w.x + w.w, y]], { tone: "text", width: 1.5, dash: [4, 3] });
        }
        if (!d.phone) sheet.text("dashed line between subgroups", w.x, w.y + w.h + 15, { tone: "muted" });
      }
    },
    asideHit(d, _box, x, y) {
      const f = this.picture(d);
      return mapHit(d, f, x, y) ?? laneHit(d, { ...f, x: f.x + f.w + (d.phone ? 14 : 18) }, x, y);
    },
    step: (d, dx, dy) => compose(d.group, [Math.max(0, Math.min(d.size[0] - 1, d.local[0] + dx)), Math.max(0, Math.min(d.size[1] - 1, d.local[1] + dy)), 0], d.size),
    rows(d) {
      const groups = lanes?.branches[0]?.groups ?? [];
      const at = groups.findIndex((g) => g.lanes.includes(d.index));
      const g = groups[at];
      const n = g?.lanes.indexOf(d.index) ?? -1;
      return [
        ...sizeRows(d),
        ...idRows(d),
        { label: "subgroup", text: g ? `${String(at).padStart(6)} of ${groups.length}` : "" },
        { label: "lane", text: g ? `${String(n).padStart(6)} of ${g.width}` : "" },
        { label: "branch", text: g ? (g.sides[n] === TRUE ? "    if" : "  else") : "" },
        texelRow(d),
      ];
    },
    label() {
      const [a, b] = lanes?.branches ?? [];
      if (!a) return "Workgroup sizes and the subgroups they fill";
      return `Workgroup sizes ${SIZES.join(", ")} and the subgroups they fill${b && a.ms !== null && b.ms !== null ? `, and a branch on ${a.label} taking ${a.ms.toFixed(3)} ms against ${b.ms.toFixed(3)} ms for ${b.label}` : ""}`;
    },
  };
}
