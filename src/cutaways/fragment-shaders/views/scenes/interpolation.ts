import { linear } from "../../../shaders/motion.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { components, type Field } from "../../../shaders/wgsl-shape.ts";
import { nearestSlot, weights } from "../../patch.ts";
import { cornersOf, drawEdges, drawView, foot, legend, markPick, spot, title, type Draw, type Scene } from "../kit.ts";
import type { Slot } from "../readback.ts";

const AXES = ["x", "y", "z", "w"];

function kindOf(f: Field): string {
  const m = /@interpolate\s*\(\s*(\w+)/.exec(f.attrs);
  return m ? m[1]! : "perspective";
}

function column(d: Draw): (Slot | null)[] {
  const r = d.read?.region;
  if (!r || !d.pick) return [];
  const x = Math.min(r.region.w - 1, Math.max(0, d.pick[0] - r.region.x));
  return Array.from({ length: r.region.h }, (_, y) => nearestSlot(r.cells[y * r.region.w + x] ?? null, d.scene.cull, d.scene.depth));
}

function extent(slots: readonly (Slot | null)[], v: number, k: number): [number, number] {
  let low = Infinity;
  let high = -Infinity;
  for (const s of slots) {
    if (!s) continue;
    const x = s.values[v]![k]!;
    low = Math.min(low, x);
    high = Math.max(high, x);
  }
  return low <= high ? [low, high] : [0, 1];
}

function plots(sheet: Sheet, box: Box, d: Draw): void {
  const fields = d.read?.region?.varyings.slice(0, 3) ?? [];
  if (!fields.length || !d.live || !d.pick) return;
  const slots = column(d);
  const n = components(fields[0]!.type)?.count ?? 1;
  let axis = 0;
  for (let k = 1; k < n; k++) {
    const a = extent(slots, 0, k);
    const b = extent(slots, 0, axis);
    if (a[1] - a[0] > b[1] - b[0]) axis = k;
  }
  const gap = 14;
  const w = (box.w - gap * (fields.length - 1)) / fields.length;
  const step = box.h / slots.length;
  const upTo = d.motion.get("scan", 1) * slots.length;
  const shared = extent(slots, 0, axis);
  fields.forEach((f, i) => {
    const b = { x: box.x + i * (w + gap), y: box.y, w, h: box.h };
    const size = components(f.type)?.count ?? 1;
    const k = Math.min(axis, size - 1);
    const smooth = components(f.type)?.scalar === "f32";
    const [low, high] = smooth && size > 1 ? shared : [0, Math.max(1, extent(slots, i, k)[1])];
    const at = (v: number): number => b.x + 5 + ((v - low) / Math.max(1e-6, high - low)) * (w - 10);
    const lit = d.focus.has(`px:in${i}`);
    sheet.text(kindOf(f), b.x, box.y - 11, { size: 12, tone: lit ? "cyan" : "text" });
    sheet.block(b, "text", lit ? 0.07 : 0.025);
    sheet.frame(b, { tone: "line-strong" });
    const line: [number, number][] = [];
    const flush = (): void => {
      if (line.length > 1) sheet.line(line, { tone: "text", width: lit ? 2.4 : 1.6 });
      line.length = 0;
    };
    slots.forEach((s, y) => {
      if (!s || y > upTo) {
        flush();
        return;
      }
      line.push([at(s.values[i]![k]!), b.y + (y + 0.5) * step]);
    });
    flush();
    const row = Math.min(d.pick![1], Math.floor(upTo));
    const here = slots[row];
    const y = b.y + (row + 0.5) * step;
    sheet.line([[b.x, y], [b.x + w, y]], { tone: "cyan", alpha: 0.6 });
    sheet.text(size > 1 ? `${f.name}.${AXES[k]}` : f.name, b.x, box.y + box.h + 16, { tone: "muted" });
    if (!here) return;
    const v = here.values[i]![k]!;
    sheet.dot(at(v), y, 5, "bg");
    sheet.dot(at(v), y, 3.6, "cyan");
    sheet.text(smooth ? v.toFixed(3) : String(Math.round(v)), b.x + w - 4, y < b.y + 22 ? y + 16 : y - 7, { mono: true, align: "right", tone: "cyan", back: true });
  });
}

export function interpolationScene(): Scene {
  return {
    detail: "Plots",
    plan: { across: 240, side: "wide" },
    region: (d) => ({ x: Math.floor((d.pick?.[0] ?? 0) / 2) * 2, y: 0, w: 2, h: d.plan.target[1] }),
    enter(m) {
      m.set("zoom", 0);
      m.go("scan", 1, 1900, { from: 0, delay: 350, ease: linear });
    },
    frame(pass, d) {
      drawView(pass, d);
      drawEdges(pass, d, { alpha: 0.55, back: 0.55, width: 1.2 });
    },
    paint(sheet, d) {
      const { picture: p, target } = d.plan;
      title(sheet, 0, "Render target", "uv from perspective on the left, linear on the right");
      if (d.pick && d.live) {
        const row = Math.min(d.pick[1], Math.floor(d.motion.get("scan", 1) * target[1]));
        const [x, y] = spot(d, d.pick[0] + 0.5, row + 0.5);
        sheet.line([[x, p.y], [x, p.y + p.h]], { tone: "cyan", alpha: 0.55 });
        sheet.line([[x, y], [d.phone ? p.x + p.w : d.plan.side!.x, y]], { tone: "cyan", alpha: 0.6 });
        const shown = d.read?.shown;
        if (shown && !d.motion.moving("scan")) {
          const t = cornersOf(d, shown.triangle);
          const w = weights(t, d.pick[0] + 0.5, d.pick[1] + 0.5);
          sheet.clip({ x: 0, y: 0, w: p.x + p.w + 14, h: p.y + p.h + 14 }, () => {
            t.forEach((c, i) => {
              const [cx, cy] = spot(d, c[0], c[1]);
              const reach = (v: number): number => 3 + 19 * Math.sqrt(Math.max(0, v));
              sheet.line([[cx, cy], [x, y]], { tone: "cyan", alpha: 0.4, dash: [2, 3] });
              sheet.dot(cx, cy, reach(w.perspective[i]!), "cyan", 0.5);
              sheet.ring(cx, cy, reach(w.screen[i]!), { tone: "text", width: 1.4 });
            });
          });
        }
      }
      markPick(sheet, d);
      sheet.frame(p, { tone: "line-strong" });
      legend(sheet, 0, foot(d), [{ mark: "dot", tone: "cyan", text: "vertex weight, perspective" }, { mark: "ring", tone: "text", text: "linear" }]);
      if (d.plan.side) plots(sheet, d.plan.side, d);
    },
    aside: (sheet, box, d) => plots(sheet, { x: box.x, y: box.y + 20, w: box.w, h: box.h - 40 }, d),
    label: () => "A floor seen at an angle, with its texture coordinate plotted down the picked column for each kind of interpolation",
  };
}
