import type { Gpu } from "../../../shaders/gpu.ts";
import { transform } from "../../../shaders/matrix.ts";
import { CLOCK, linear } from "../../../shaders/motion.ts";
import { Painter } from "../../../shaders/painter.ts";
import { inside, type Box } from "../../../shaders/sheet.ts";
import { PARTICLE_FLOATS } from "../../data.ts";
import type { V3 } from "../../layout.ts";
import { idRows, legend, part, pickFrame, sizeRows, title, type Draw, type Scene } from "../kit.ts";

const CELLS = `fn picture(at_view: vec2f, screen: vec2f, scale: f32) -> vec4f {
  let cell = floor(at_view);
  let i = u32(cell.x) + u32(cell.y) * u32(P.values[0].x);
  if (i * 8u + 3u >= arrayLength(&data)) {
    return vec4f(0.0);
  }
  let age = clamp(bitcast<f32>(data[i * 8u + 3u]) / P.values[0].y, 0.0, 1.0);
  let size = P.view.zw / P.source.zw;
  let near = length((at_view - cell - 0.5) * size) - (0.13 + 0.31 * age) * min(size.x, size.y);
  let color = mix(vec3f(0.5, 0.75, 0.85), vec3f(0.85, 0.76, 0.63), age);
  return tint(color, soft(near, 1.0));
}`;

const FIELDS = ["x", "y", "z", "age", "x", "y", "z", "time"];

const COLS = 16;
const ROWS = 32;

function boxes(d: Draw): { picture: Box; buffer: Box } {
  const { area } = d;
  const w = Math.round(area.w * 0.44);
  const label = d.phone ? 24 : 44;
  return { picture: { ...area, w }, buffer: { x: area.x + w + label, y: area.y, w: area.w - w - label, h: area.h } };
}

function project(d: Draw, box: Box, p: ArrayLike<number>, i: number): [number, number] | null {
  if (!d.values) return null;
  const at = i * PARTICLE_FLOATS;
  const [x, y, , w] = transform(d.values.viewProj, [p[at]!, p[at + 1]!, p[at + 2]!, 1]);
  return w > 0 ? [box.x + ((x / w + 1) / 2) * box.w, box.y + ((1 - y / w) / 2) * box.h] : null;
}

export async function particlesScene(gpu: Gpu): Promise<Scene> {
  const painter = await Painter.create(gpu, { code: CELLS, textures: [], buffer: true, values: 1 }, { depth: true });

  const at = (d: Draw, x: number, y: number): V3 | null => {
    const { picture, buffer } = boxes(d);
    if (inside(buffer, x, y)) return [Math.floor(((y - buffer.y) / buffer.h) * ROWS) * COLS + Math.floor(((x - buffer.x) / buffer.w) * COLS), 0, 0];
    if (!inside(picture, x, y) || !d.read) return null;
    const p = new Float32Array(d.read.cells);
    let best = -1;
    let least = 26 ** 2;
    for (let i = 0; i < d.scene.instances; i++) {
      const s = project(d, picture, p, i);
      const far = s ? (s[0] - x) ** 2 + (s[1] - y) ** 2 : Infinity;
      if (far < least) {
        least = far;
        best = i;
      }
    }
    return best >= 0 ? [best, 0, 0] : null;
  };

  return {
    detail: "Particle",
    place: "main",
    picture: (d) => boxes(d).picture,
    enter(m, time) {
      m.go(CLOCK, time + 1.6, 1600, { from: time, ease: linear });
    },
    frame(pass, d) {
      const { buffer } = boxes(d);
      if (!d.gpu.cells) return;
      painter.begin();
      painter.feed(d.gpu.cells);
      painter.draw(pass, d.surface.pixels(buffer), { x: 0, y: 0, w: COLS, h: ROWS }, [[COLS, 2.4, 0, 0]], []);
      painter.flush();
    },
    paint(sheet, d) {
      const { picture, buffer } = boxes(d);
      title(sheet, picture.x, 0, "Particles", d.phone ? "" : `${d.scene.instances} instances`, picture.w);
      sheet.frame(picture, { tone: "line-strong" });
      title(sheet, buffer.x, 0, "Storage buffer", d.phone ? "" : `${d.dispatch[0]} workgroups of ${d.size[0]}`);
      const lit = d.focus.has("storage");
      for (let g = 0; g <= d.dispatch[0]; g++) {
        const y = buffer.y + (g / d.dispatch[0]) * buffer.h;
        sheet.line([[buffer.x - (d.phone ? 14 : 22), y], [buffer.x + buffer.w, y]], { tone: lit || d.focus.has("workgroups") ? "cyan" : "line-strong" });
        if (g < d.dispatch[0]) sheet.text(String(g), buffer.x - (d.phone ? 8 : 12), y + buffer.h / d.dispatch[0] / 2, { mono: true, align: "center", base: "middle", tone: g === d.group[0] ? "text" : "muted" });
      }
      const own = part(buffer, COLS, ROWS, d.sel[0] % COLS, Math.floor(d.sel[0] / COLS));
      const spot = d.live ? project(d, picture, new Float32Array(d.read!.cells), d.sel[0]) : null;
      if (spot) {
        sheet.clip(picture, () => {
          sheet.ring(spot[0], spot[1], 9, { tone: "bg", width: 3.5, alpha: 0.7 });
          sheet.ring(spot[0], spot[1], 9, { tone: "cyan", width: 1.75 });
        });
        sheet.line([[Math.min(picture.x + picture.w, spot[0] + 9), spot[1]], [picture.x + picture.w + 3, spot[1]], [own.x - 2, own.y + own.h / 2]], { tone: "cyan", alpha: 0.75 });
      }
      pickFrame(sheet, own);
      legend(sheet, d, [
        { mark: "frame", tone: "cyan", text: "picked particle" },
        { mark: "dot", tone: "sand", text: "a larger dot is older" },
      ]);
    },
    aside(sheet, box, d) {
      const i = d.sel[0];
      const label = 50;
      const w = (box.w - label) / 8;
      const row = d.phone ? 26 : 34;
      const near = 12;
      const first = Math.max(0, Math.min(d.scene.instances - near, i - 5));
      title(sheet, box.x, box.y, `Particle ${i}`, "32 bytes", box.w);
      const strip = { x: box.x, y: box.y + 22, w: box.w, h: d.phone ? 18 : 22 };
      for (let k = 0; k < near; k++) {
        const b = part(strip, near, 1, k, 0);
        const own = first + k === i;
        sheet.frame(b, { tone: "line-strong" });
        sheet.text(String(first + k), b.x + b.w / 2, b.y + b.h / 2 + 0.5, { mono: true, align: "center", base: "middle", tone: own ? "cyan" : "muted" });
      }
      const own = part(strip, near, 1, i - first, 0);
      const top = strip.y + strip.h + (d.phone ? 16 : 26);
      sheet.fill([[own.x, own.y + own.h], [own.x + own.w, own.y + own.h], [box.x + box.w, top], [box.x + label, top]], "cyan", 0.09);
      pickFrame(sheet, own);
      const halves = [["position", 0, 3], ["velocity", 4, 3]] as const;
      for (const [name, from, n] of halves) sheet.text(name, box.x + label + from * w + (n * w) / 2, top + 12, { tone: "muted", align: "center" });
      const read = d.live ? d.read! : null;
      const now = read ? new Float32Array(read.cells) : null;
      const before = read ? new Float32Array(read.before) : null;
      const lines = [["read", before], ["written", now]] as const;
      const y0 = top + 34;
      for (let k = 0; k < 8; k++) {
        const x = box.x + label + k * w;
        sheet.text(FIELDS[k]!, x + w / 2, top + 27, { mono: true, align: "center", tone: "text" });
        lines.forEach(([, data], r) => {
          const b = { x, y: y0 + r * (row + (d.phone ? 10 : 20)), w, h: row };
          const v = data?.[i * PARTICLE_FLOATS + k];
          const moved = now && before && now[i * PARTICLE_FLOATS + k] !== before[i * PARTICLE_FLOATS + k];
          sheet.frame(b, { tone: k % 4 === 0 ? "text" : "line-strong", alpha: k % 4 === 0 ? 0.5 : 1 });
          if (v !== undefined) sheet.text(v.toFixed(2), b.x + b.w / 2, b.y + b.h / 2 + 0.5, { mono: true, align: "center", base: "middle", tone: r === 1 && moved ? "cyan" : "text" });
        });
      }
      lines.forEach(([name], r) => sheet.text(name, box.x, y0 + r * (row + (d.phone ? 10 : 20)) + row / 2 + 0.5, { tone: "muted", base: "middle" }));
      const foot = y0 + row * 2 + (d.phone ? 24 : 36);
      sheet.text("0", box.x + label, foot, { mono: true, tone: "muted" });
      sheet.text("16", box.x + label + 4 * w, foot, { mono: true, tone: "muted", align: "center" });
      sheet.text("32 bytes", box.x + box.w, foot, { mono: true, tone: "muted", align: "right" });
    },
    hit: at,
    step: (d, dx, dy) => [d.sel[0] + dx + dy * COLS, 0, 0],
    rows(d) {
      const p = d.read ? new Float32Array(d.read.cells) : null;
      const o = d.sel[0] * PARTICLE_FLOATS;
      const lit = d.focus.has("storage") ? { tone: "pick" as const } : {};
      const three = (k: number): string => (p ? [0, 1, 2].map((n) => p[o + k + n]!.toFixed(2).padStart(6)).join("") : "");
      return [
        ...sizeRows(d),
        ...idRows(d),
        { label: "position", text: three(0), ...lit },
        { label: "velocity", text: three(4), ...lit },
        { label: "age", text: p ? `${p[o + 3]!.toFixed(2).padStart(6)} s` : "", ...lit },
      ];
    },
    label: (d) => `${d.scene.instances} particles drawn from a storage buffer, and the buffer as ${d.dispatch[0]} blocks of ${d.size[0]} particles`,
  };
}
