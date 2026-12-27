import type { Gpu } from "../../../shaders/gpu.ts";
import { CLOCK, linear } from "../../../shaders/motion.ts";
import type { PageFrame } from "../../../shaders/page.ts";
import type { Scene as GpuScene } from "../../../shaders/scene.ts";
import { fit, inside, type Box, type Sheet } from "../../../shaders/sheet.ts";
import { snapPitch, dotField } from "../dots.ts";
import { IndirectTool, OBJECTS, placeObject, type IndirectRead } from "../indirect.ts";
import { legend, title, type Draw, type Scene } from "../kit.ts";
import { ObjectMap } from "../objects.ts";

const PER_ROW = 8;

function frames(d: Draw): { map: Box; view: Box } {
  const { area } = d;
  const gap = d.phone ? 12 : 28;
  const side = Math.min(area.h, (area.w - gap) * 0.54);
  const right = { x: area.x + side + gap, y: area.y, w: area.w - side - gap, h: d.phone ? area.h - 34 : area.h - 100 };
  return { map: { x: area.x, y: area.y, w: side, h: side }, view: { ...fit(right, right.w / Math.min(right.h, right.w * 0.8)), y: area.y } };
}

export function indirectScene(gpu: Gpu, scene: GpuScene): Scene {
  const tool = new IndirectTool(scene);
  const map = new ObjectMap(gpu, scene);
  let read: IndirectRead | null = null;
  let last: PageFrame | null = null;

  const slotOf = (d: Draw): number => (read ? read.list.indexOf(d.sel[0]) : -1);

  function blocks(sheet: Sheet, box: Box, d: Draw, used: number, launched: number, chosen: number, grouped: boolean): void {
    const n = OBJECTS / d.lanes;
    const pitch = snapPitch(sheet, Math.min((box.w / PER_ROW - 8) / 8, (box.h / 2 - 7) / 8));
    for (let g = 0; g < n; g++) {
      const x = box.x + 2 + (g % PER_ROW) * (box.w / PER_ROW);
      const y = box.y + 2 + Math.floor(g / PER_ROW) * (box.h / 2);
      const field = { x, y, cols: 8, pitch };
      const frame = { x: x - 2, y: y - 2, w: pitch * 8 + 4, h: pitch * 8 + 4 };
      if (g >= launched) {
        sheet.frame(frame, { tone: "line-strong", dash: [2, 3] });
        continue;
      }
      const full = Math.max(0, Math.min(d.lanes, used - g * d.lanes));
      if (grouped) {
        dotField(sheet, field, 0, full, "sand");
        dotField(sheet, field, full, d.lanes, "coral", true);
      } else {
        for (let i = 0; i < d.lanes; i++) dotField(sheet, field, i, i + 1, read?.lit.has(g * d.lanes + i) ? "sand" : "line-strong");
      }
      sheet.frame(frame, { tone: "line-strong" });
      if (chosen >= 0 && Math.floor(chosen / d.lanes) === g) {
        const at = chosen % d.lanes;
        sheet.frame({ x: x + (at % 8) * pitch - 0.5, y: y + Math.floor(at / 8) * pitch - 0.5, w: pitch + 1, h: pitch + 1 }, { tone: "cyan", width: 1.75 });
      }
    }
  }

  function words(sheet: Sheet, x: number, y: number, w: number, values: readonly number[], hot: number): number {
    values.forEach((v, i) => {
      const b = { x: x + i * w, y, w, h: 22 };
      sheet.frame(b, { tone: "line-strong" });
      sheet.text(String(v), b.x + w / 2, b.y + 11.5, { mono: true, align: "center", base: "middle", tone: i === hot ? "sand" : "text" });
    });
    return x + values.length * w;
  }

  return {
    detail: "Passes",
    place: "main",
    picture: (d) => frames(d).view,
    async prepare(program) {
      await Promise.all([tool.prepare(program), map.prepare(program)]);
    },
    run(f) {
      last = f;
      return tool.encode(f.encoder, f.program, f.groups);
    },
    launch: (pass) => tool.draw(pass),
    async collect() {
      read = await tool.read();
    },
    enter(m, time) {
      m.go(CLOCK, time + 1.8, 1800, { from: time, ease: linear });
    },
    frame(pass, d) {
      const b = d.surface.pixels(frames(d).map);
      if (!last) return;
      pass.setViewport(b.x, b.y, b.w, b.h, 0, 1);
      map.draw(pass, last.program, last.groups, (p) => tool.draw(p));
    },
    paint(sheet, d) {
      const f = frames(d);
      title(sheet, f.map.x, 0, "From above", d.phone ? "" : `${OBJECTS.toLocaleString("en-US")} objects`, f.map.w);
      sheet.frame(f.map, { tone: "line-strong" });
      title(sheet, f.view.x, 0, "Drawn", d.phone ? "" : "what the camera sees", f.view.w);
      sheet.frame(f.view, { tone: "line-strong" });
      const r = d.live ? read : null;
      const [x, y] = placeObject(d.sel[0]);
      const at = [f.map.x + ((x + 16) / 32) * f.map.w, f.map.y + ((16 - y) / 32) * f.map.h] as const;
      sheet.ring(at[0], at[1], 6.5, { tone: "bg", width: 3.5, alpha: 0.7 });
      sheet.ring(at[0], at[1], 6.5, { tone: "cyan", width: 1.75 });
      const top = f.view.y + f.view.h + (d.phone ? 18 : 30);
      if (r && d.phone) sheet.text(`${r.visible} visible, ${r.groups[0]} workgroups`, f.view.x, top, { size: 11 });
      if (r && !d.phone) {
        const line = (k: number, name: string, value: string): void => {
          sheet.text(name, f.view.x, top + k * 19, { tone: "muted" });
          sheet.text(value, f.view.x + 118, top + k * 19, { mono: true, size: 12.5 });
        };
        line(0, "visible objects", String(r.visible));
        line(1, `divided by ${d.lanes}`, (r.visible / d.lanes).toFixed(2));
        line(2, "workgroups", String(r.groups[0]));
      }
      legend(sheet, d, [
        { mark: "dot", tone: "sand", text: "in view" },
        { mark: "dot", tone: "muted", text: "culled", alpha: 0.7 },
        { mark: "ring", tone: "cyan", text: "picked object" },
      ]);
    },
    aside(sheet, box, d) {
      const r = d.live ? read : null;
      const n = OBJECTS / d.lanes;
      const h = d.phone ? 52 : 82;
      const y1 = box.y + 20;
      const y2 = y1 + h + (d.phone ? 22 : 30);
      const y3 = y2 + 22 + (d.phone ? 24 : 42);
      title(sheet, box.x, y1 - 20, "Cull", `${n} workgroups, one invocation per object`, box.w);
      if (!r) return;
      blocks(sheet, { x: box.x, y: y1, w: box.w, h }, d, OBJECTS, n, d.sel[0], false);
      title(sheet, box.x, y2 - 20, "Prepare", "one invocation writes the counts into the buffer", box.w);
      const w = d.phone ? 36 : 44;
      const end = words(sheet, box.x, y2, w, r.groups, 0);
      words(sheet, end + 24, y2, w, r.draw, 1);
      if (!d.phone) {
        sheet.text("for the dispatch", box.x, y2 + 35, { tone: "muted" });
        sheet.text("for the draw", end + 24, y2 + 35, { tone: "muted" });
      }
      const idle = r.groups[0] * d.lanes - r.visible;
      title(sheet, box.x, y3 - 20, "Grow", `${r.groups[0]} workgroups, ${idle} invocations return early`, box.w);
      blocks(sheet, { x: box.x, y: y3, w: box.w, h }, d, r.visible, r.groups[0], slotOf(d), true);
    },
    hit(d, x, y) {
      const { map: b } = frames(d);
      if (!inside(b, x, y)) return null;
      const at = [((x - b.x) / b.w) * 32 - 16, 16 - ((y - b.y) / b.h) * 32] as const;
      let best = 0;
      let least = Infinity;
      for (let i = 0; i < OBJECTS; i++) {
        const p = placeObject(i);
        const far = (p[0] - at[0]) ** 2 + (p[1] - at[1]) ** 2;
        if (far < least) {
          least = far;
          best = i;
        }
      }
      return [best, 0, 0];
    },
    step: (d, dx, dy) => [d.sel[0] + dx - dy * 32, 0, 0],
    rows(d) {
      const slot = slotOf(d);
      const [x, y] = placeObject(d.sel[0]);
      const r = read;
      return [
        { label: "object", text: String(d.sel[0]).padStart(6) },
        { label: "position", text: `${x.toFixed(2).padStart(7)}${y.toFixed(2).padStart(7)}` },
        { label: "in view", text: slot >= 0 ? "   yes" : "    no" },
        { label: "cull group", text: String(d.group[0]).padStart(6) },
        { label: "list slot", text: slot >= 0 ? String(slot).padStart(6) : "  none" },
        { label: "grow group", text: slot >= 0 ? String(Math.floor(slot / d.lanes)).padStart(6) : "  none" },
        { label: "visible", text: r ? `${String(r.visible).padStart(6)} of ${OBJECTS.toLocaleString("en-US")}` : "" },
        { label: "dispatch", text: r ? r.groups.map((v) => String(v).padStart(6)).join("") : "" },
        { label: "draw", text: r ? r.draw.map((v) => String(v).padStart(5)).join("") : "" },
      ];
    },
    label: () => (read ? `${read.visible} of ${OBJECTS} objects in view, so the indirect dispatch runs ${read.groups[0]} workgroups` : "Objects culled against the view on the GPU"),
  };
}
