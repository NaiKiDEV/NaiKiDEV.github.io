import type { Gpu } from "../../../shaders/gpu.ts";
import { linear } from "../../../shaders/motion.ts";
import { FLOATS_PER_VERTEX } from "../../../shaders/scene.ts";
import { inside, type Box, type Sheet } from "../../../shaders/sheet.ts";
import { HEAD, LEGEND, PHONE, helperCounts, quadOf, type Plan } from "../../patch.ts";
import { foot, inset, legend, picture, title, wholeSource, type Draw, type Scene } from "../kit.ts";
import { readRegion, type RegionRead } from "../readback.ts";

const ACROSS = 34;

function bigTriangle(): Float32Array {
  const v = (x: number, y: number): number[] => [x, y, 0, 0, 0, 1, (x + 1) / 2, (1 - y) / 2];
  return new Float32Array([...v(-1, -1), ...v(3, -1), ...v(-1, 3)]);
}

interface Pass {
  readonly name: string;
  readonly shape: readonly (readonly (readonly [number, number])[])[];
  readonly read: RegionRead | null;
  readonly helpers: readonly number[];
  readonly fragments: number;
}

export function screenScene(gpu: Gpu): Scene {
  const data = bigTriangle();
  const mesh = gpu.device.createBuffer({ size: data.byteLength, usage: 0x20 | 0x8 });
  gpu.device.queue.writeBuffer(mesh, 0, data as Float32Array<ArrayBuffer>);
  let passes: Pass[] = [];

  const pass = (name: string, shape: Pass["shape"], read: RegionRead | null): Pass => ({
    name,
    shape,
    read,
    helpers: read ? helperCounts(read, "none", [0, 0]) : [],
    fragments: read ? read.cells.reduce((n, c) => n + c.total, 0) : 0,
  });

  function boxes(d: Draw): [Box, Box] {
    const { picture: p, side } = d.plan;
    return [p, { ...p, x: side!.x }];
  }

  function shape(sheet: Sheet, box: Box, d: Draw, p: Pass): void {
    const ratio = d.plan.target[0] / d.plan.target[1];
    const h = Math.min(box.h / 2.08, box.w / ratio / 2.08);
    const w = h * ratio;
    const at = ([x, y]: readonly [number, number]): [number, number] => [box.x + ((x + 1) / 2) * w, box.y + box.h - 2 - ((y + 1) / 2) * h];
    const screen = { x: box.x, y: box.y + box.h - 2 - h, w, h };
    p.shape.forEach((t, i) => {
      sheet.fill(t.map(at), "text", i === 0 ? 0.12 : 0.06);
      sheet.line(t.map(at), { tone: "text", alpha: 0.8 }, true);
    });
    sheet.frame(screen, { tone: "blue", width: 2 });
  }

  function grid(sheet: Sheet, box: Box, d: Draw, p: Pass): void {
    const r = p.read;
    if (!r || !d.live) return;
    const size = box.w / d.plan.target[0];
    const t = d.motion.get("cards", 1) * 2;
    const total = r.cells.length;
    r.cells.forEach((c, i) => {
      const x = i % r.region.w;
      const y = Math.floor(i / r.region.w);
      const b = { x: box.x + x * size, y: box.y + y * size, w: size, h: size };
      const order = i / total;
      const drawn = c.slots.some((s) => order < t - s.triangle);
      if (!drawn) sheet.block(inset(b, 0.25), "bg", 0.86);
    });
    for (let i = 0; i < total; i++) {
      const x = i % r.region.w;
      const y = Math.floor(i / r.region.w);
      if (x % 2 || y % 2) continue;
      const twice = [0, 1, r.region.w, r.region.w + 1].some((k) => p.helpers[i + k]! > 0);
      const b = { x: box.x + x * size, y: box.y + y * size, w: size * 2, h: size * 2 };
      if (!twice || t < 2) continue;
      sheet.hatch(b, "text", 0.7, 5);
      sheet.frame(inset(b, 0.5), { tone: "text", width: d.focus.has("px:helpers") || d.focus.has("px:quad") ? 2.6 : 1.5 });
    }
  }

  return {
    detail: null,
    plan: { across: ACROSS, side: "always" },
    layout(width, height, dpr): Plan {
      const phone = width < PHONE;
      const gap = phone ? 14 : 28;
      const w = Math.floor((width - gap) / 2);
      const unit = Math.max(1, Math.floor((w / ACROSS) * dpr)) / dpr;
      const top = HEAD + Math.round((height - HEAD - LEGEND) * (phone ? 0.3 : 0.34));
      const rows = Math.max(4, Math.min(24, Math.floor((height - top - LEGEND - 18) / unit / 2) * 2));
      const p = { x: 0, y: top, w: ACROSS * unit, h: rows * unit };
      return { picture: p, side: { ...p, x: width - p.w }, unit, target: [ACROSS, rows] };
    },
    enter(m) {
      m.set("zoom", 0);
      m.go("cards", 1, 3000, { from: 0, delay: 400, ease: linear });
    },
    async inspect(read, d) {
      const all = { x: 0, y: 0, w: d.plan.target[0], h: d.plan.target[1] };
      const [two, one] = await Promise.all([readRegion(read.probe, all), readRegion(read.probe, all, { buffer: mesh, count: data.length / FLOATS_PER_VERTEX })]);
      passes = [
        pass("Two triangles", [[[-1, -1], [1, -1], [1, 1]], [[-1, -1], [1, 1], [-1, 1]]], two),
        pass("One triangle", [[[-1, -1], [3, -1], [-1, 3]]], one),
      ];
    },
    frame(gpuPass, d) {
      for (const b of boxes(d)) picture(gpuPass, d, b, wholeSource(d), { mode: "layers", amount: 1, alpha: 0.6 });
    },
    paint(sheet, d) {
      const [a, b] = boxes(d);
      [a, b].forEach((box, i) => {
        const p = passes[i];
        if (!p) return;
        const helpers = p.helpers.reduce((n, h) => n + h, 0);
        title(sheet, box.x, p.name);
        if (!d.phone) {
          const x = box.x + box.w - 118;
          ([[p.fragments, "fragments"], [helpers, "helpers"], [helpers / 2, "quads shaded twice"]] as const).forEach(([n, name], k) => {
            const y = HEAD + 26 + k * 24;
            sheet.text(n.toLocaleString("en-US"), x - 8, y, { size: 14, mono: true, align: "right", tone: "text" });
            sheet.text(name, x, y, { tone: "muted" });
          });
        }
        shape(sheet, { x: box.x, y: HEAD, w: box.w, h: box.y - HEAD - 14 }, d, p);
        grid(sheet, box, d, p);
        sheet.frame(box, { tone: "line-strong" });
        if (!d.pick) return;
        const k = box.w / d.plan.target[0];
        const [qx, qy] = quadOf(d.pick[0], d.pick[1]);
        if (d.focus.has("px:quad")) sheet.frame({ x: box.x + qx * k, y: box.y + qy * k, w: k * 2, h: k * 2 }, { tone: "text", width: 2 });
        const at = { x: box.x + d.pick[0] * k, y: box.y + d.pick[1] * k, w: k, h: k };
        sheet.frame(at, { tone: "bg", width: 4 });
        sheet.frame(at, { tone: "cyan", width: 2 });
      });
      const total = (p: Pass | undefined): number => p?.helpers.reduce((n, h) => n + h, 0) ?? 0;
      if (d.phone) boxes(d).forEach((box, i) => sheet.text(`${total(passes[i])} helpers`, box.x, foot(d), { tone: "muted" }));
      else legend(sheet, 0, foot(d), [{ mark: "frame", tone: "blue", text: "screen" }, { mark: "hatch", tone: "text", text: "quad shaded by both triangles" }]);
    },
    hit(d, x, y) {
      const box = boxes(d).find((q) => inside(q, x, y));
      return box ? [((x - box.x) / box.w) * d.plan.target[0], ((y - box.y) / box.h) * d.plan.target[1]] : null;
    },
    label() {
      const n = passes[0]?.helpers.reduce((s, h) => s + h, 0) ?? 0;
      return `The screen covered by two triangles, which need ${n} helpers along their diagonal, and by one triangle, which needs none`;
    },
  };
}
