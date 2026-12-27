import { CLOCK, easeOut, linear, span } from "../../../shaders/motion.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { cornersOf, drawEdges, drawView, foot, inset, legend, markPick, title, type Draw, type Scene } from "../kit.ts";

const GRID = 5;

function winding(sheet: Sheet, box: Box, d: Draw): void {
  const shown = d.read?.shown;
  if (!shown || !d.live) return;
  const t = cornersOf(d, shown.triangle);
  const xs = t.map((c) => c[0]);
  const ys = t.map((c) => c[1]);
  const w = Math.max(...xs) - Math.min(...xs) || 1;
  const h = Math.max(...ys) - Math.min(...ys) || 1;
  const pad = 26;
  const sx = (box.w - pad * 2) / w;
  const sy = (box.h - pad * 2) / h;
  const scale = Math.min(sy, sx);
  const wide = Math.min(sx, scale * 6);
  const at = (c: readonly number[]): [number, number] => [box.x + box.w / 2 + (c[0]! - (Math.max(...xs) + Math.min(...xs)) / 2) * wide, box.y + box.h / 2 + (c[1]! - (Math.max(...ys) + Math.min(...ys)) / 2) * scale];
  const p = t.map(at);
  const tone = shown.front ? "text" : "violet";
  sheet.fill(p, tone, 0.16);
  sheet.line(p, { tone, alpha: 0.6 }, true);
  const mid = [(p[0]![0] + p[1]![0] + p[2]![0]) / 3, (p[0]![1] + p[1]![1] + p[2]![1]) / 3] as const;
  const turn = d.motion.get("turn", 1);
  for (let i = 0; i < 3; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % 3]!;
    const k = span(turn, i / 3, (i + 1) / 3);
    if (k > 0) {
      const to = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k] as const;
      sheet.line([a, to], { tone, width: 2.4 });
      if (k > 0.3) sheet.head(a[0] + (b[0] - a[0]) * k * 0.62, a[1] + (b[1] - a[1]) * k * 0.62, Math.atan2(b[1] - a[1], b[0] - a[0]), 10, tone);
    }
    const far = Math.hypot(a[0] - mid[0], a[1] - mid[1]) || 1;
    sheet.text(String(i), a[0] + ((a[0] - mid[0]) / far) * 14, a[1] + ((a[1] - mid[1]) / far) * 14 + 4, { mono: true, align: "center", tone });
  }
}

function centres(sheet: Sheet, box: Box, d: Draw): void {
  const read = d.read;
  if (!read || !d.pick) return;
  const size = Math.min(box.w, box.h - 20) / GRID;
  const { color, width, height } = read.pipeline.capture;
  const x0 = d.pick[0] - 2;
  const y0 = d.pick[1] - 2;
  const lit = d.focus.has("px:position");
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      if (x0 + x < 0 || y0 + y < 0 || x0 + x >= width || y0 + y >= height) continue;
      const k = ((y0 + y) * width + x0 + x) * 4;
      const b = inset({ x: box.x + x * size, y: box.y + y * size, w: size, h: size }, 0.5);
      sheet.paint(`rgb(${color[k]} ${color[k + 1]} ${color[k + 2]})`, b);
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      sheet.dot(cx, cy, 2.4, "bg");
      sheet.dot(cx, cy, 1.4, "text");
    }
  }
  const p = { x: box.x + 2 * size, y: box.y + 2 * size, w: size, h: size };
  sheet.frame(inset(p, 1), { tone: "cyan", width: 2 });
  const cx = p.x + size / 2;
  const cy = p.y + size / 2;
  sheet.line([[cx, cy], [cx, box.y + size * GRID + 5]], { tone: "cyan", width: lit ? 2 : 1 });
  sheet.line([[cx, cy], [box.x + size * GRID + 6, cy]], { tone: "cyan", width: lit ? 2 : 1 });
  sheet.text(`x ${d.pick[0] + 0.5}`, cx, box.y + size * GRID + 17, { mono: true, tone: "cyan", align: "center" });
  sheet.text(`y ${d.pick[1] + 0.5}`, box.x + size * GRID + 10, cy + 4, { mono: true, tone: "cyan" });
}

function detail(sheet: Sheet, box: Box, d: Draw): void {
  const tall = box.h > 260;
  const grid = tall ? { x: box.x, y: box.y, w: box.w - 60, h: box.h * 0.5 } : { x: box.x, y: box.y, w: box.w * 0.42, h: box.h };
  title(sheet, grid.x, "Pixel centres", "", grid.y - 11);
  centres(sheet, grid, d);
  const rest = tall ? { x: box.x, y: grid.y + grid.h + 34, w: box.w, h: box.h - grid.h - 34 } : { x: box.x + box.w * 0.62, y: box.y, w: box.w * 0.38, h: box.h };
  const shown = d.read?.shown;
  title(sheet, rest.x, d.phone ? "Winding" : "Picked triangle", !shown ? "" : d.phone ? (shown.front ? "front" : "back") : shown.front ? "front-facing" : "back-facing", rest.y - 11);
  winding(sheet, rest, d);
}

export function facingScene(): Scene {
  return {
    detail: "Centre",
    plan: { across: 160, side: "wide" },
    enter(m) {
      m.set("zoom", 0);
      m.go(CLOCK, 1.4, 1900, { from: 0, delay: 200, ease: easeOut });
      m.go("turn", 1, 1000, { from: 0, delay: 2300, ease: linear });
    },
    frame(pass, d) {
      drawView(pass, d);
      drawEdges(pass, d, { alpha: 0.28, back: 0.55, width: 0.9 });
    },
    paint(sheet, d) {
      title(sheet, 0, "Open tube", "culling off");
      markPick(sheet, d);
      sheet.frame(d.plan.picture, { tone: "line-strong" });
      legend(sheet, 0, foot(d), [{ mark: "line", tone: "text", text: "front-facing" }, { mark: "line", tone: "violet", text: "back-facing" }]);
      if (d.plan.side) detail(sheet, d.plan.side, d);
    },
    aside: (sheet, box, d) => detail(sheet, { ...box, y: box.y + 22, h: box.h - 26 }, d),
    label: (d) => (d.read?.shown ? `An open tube seen from outside and inside. The picked triangle is ${d.read.shown.front ? "front-facing" : "back-facing"}` : "An open tube"),
  };
}
