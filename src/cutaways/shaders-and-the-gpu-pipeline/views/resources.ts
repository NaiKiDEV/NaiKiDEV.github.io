import { stripComments } from "../../shaders/program.ts";
import type { Box, Sheet } from "../../shaders/sheet.ts";

export interface Binding {
  readonly group: number;
  readonly binding: number;
  readonly name: string;
  readonly kind: "uniform" | "texture" | "sampler" | "other";
}

export function bindings(code: string): Binding[] {
  const out: Binding[] = [];
  const re = /@group\s*\(\s*(\d+)\s*\)\s*@binding\s*\(\s*(\d+)\s*\)\s*var\s*(<[^>]*>)?\s*(\w+)\s*:\s*([\w<>, ]+)/g;
  for (const m of stripComments(code).matchAll(re)) {
    const kind = m[3]?.includes("uniform") ? "uniform" : m[5]!.startsWith("texture") ? "texture" : m[5]!.startsWith("sampler") ? "sampler" : "other";
    out.push({ group: Number(m[1]), binding: Number(m[2]), name: m[4]!, kind });
  }
  return out;
}

export interface SplitBoxes {
  readonly texture: Box;
  readonly frame: Box;
}

const LABEL = 18;

export function splitBoxes(width: number, height: number, ratio: number, buffers: boolean): SplitBoxes {
  const gap = Math.max(16, width * 0.04);
  const strips = buffers ? 84 : 0;
  const side = Math.floor(Math.min(width * 0.42, height - LABEL - strips));
  const w = width - side - gap;
  const h = w / ratio;
  const top = LABEL + Math.max(0, (height - LABEL - strips - side) / 2);
  return {
    texture: { x: 0, y: top, w: side, h: side },
    frame: { x: side + gap, y: top + Math.max(0, (side - h) / 2), w, h },
  };
}

const FIELDS: readonly { name: string; bytes: number }[] = [
  { name: "view_proj", bytes: 64 },
  { name: "model", bytes: 64 },
  { name: "light, time", bytes: 16 },
];

export interface BufferLook {
  readonly bindings: readonly Binding[];
  readonly triangle: number;
  readonly vertices: number;
  readonly corners: readonly (readonly [number, number])[];
  readonly bound: number;
}

export function drawBuffers(sheet: Sheet, width: number, height: number, look: BufferLook): void {
  const gap = Math.max(16, width * 0.04);
  const h = 20;
  const y = height - h - 1;
  const uniform = look.bindings.find((b) => b.kind === "uniform");
  const half = width * 0.42;
  const alpha = (k: number): number => 0.25 + 0.75 * Math.max(0, Math.min(1, look.bound - k));
  if (uniform) {
    const a = alpha(1);
    sheet.text(`${place(uniform, width)}  ${uniform.name}`, 0, y - 8, { tone: "text", alpha: a });
    const total = FIELDS.reduce((s, f) => s + f.bytes, 0);
    let x = 0;
    for (const f of FIELDS) {
      const w = (f.bytes / total) * half;
      sheet.block({ x, y, w: w - 1, h }, "text", 0.1 * a);
      sheet.frame({ x, y, w: w - 1, h }, { tone: "line-strong", alpha: a });
      if (sheet.measure(f.name) < w - 8) sheet.text(f.name, x + 6, y + 14, { tone: "muted", alpha: a });
      x += w;
    }
  }
  const left = half + gap;
  const room = width - left;
  const a = alpha(3);
  sheet.text("Vertex buffer", left, y - 8, { alpha: a });
  const shown = Math.min(look.vertices, Math.floor(room / 5));
  const first = look.triangle < 0 ? 0 : Math.max(0, Math.min(look.vertices - shown, look.triangle * 3 + 1 - Math.floor(shown / 2)));
  const step = room / shown;
  for (let i = 0; i < shown; i++) {
    const v = first + i;
    const on = look.triangle >= 0 && Math.floor(v / 3) === look.triangle;
    const x = left + i * step;
    sheet.block({ x, y, w: step - 1.2, h }, on ? "cyan" : "text", on ? 1 : (Math.floor(v / 3) % 2 ? 0.2 : 0.13) * a);
    const corner = look.corners[v - look.triangle * 3];
    if (on && corner && look.bound >= 4) sheet.line([[x + step / 2, y], [corner[0], corner[1]]], { tone: "cyan", alpha: 0.45 });
  }
}

export function place(b: Binding, width: number): string {
  return width < 480 ? `binding ${b.binding}` : `group ${b.group}, binding ${b.binding}`;
}

export function drawFilter(sheet: Sheet, box: Box, uv: readonly [number, number], size: readonly [number, number], texel: (x: number, y: number) => string): void {
  const x = (uv[0] - Math.floor(uv[0])) * size[0] - 0.5;
  const y = (uv[1] - Math.floor(uv[1])) * size[1] - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const cell = box.w / 2;
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 2; i++) {
      const b = { x: box.x + i * cell, y: box.y + j * cell, w: cell, h: cell };
      sheet.paint(texel((x0 + i + size[0]) % size[0], (y0 + j + size[1]) % size[1]), b);
      sheet.dot(b.x + cell / 2, b.y + cell / 2, 1.6, "bg", 0.9);
    }
  }
  sheet.line([[box.x + cell, box.y], [box.x + cell, box.y + box.h]], { tone: "bg" });
  sheet.line([[box.x, box.y + cell], [box.x + box.w, box.y + cell]], { tone: "bg" });
  sheet.frame(box, { tone: "text", alpha: 0.8 });
  const px = box.x + cell / 2 + (x - x0) * cell;
  const py = box.y + cell / 2 + (y - y0) * cell;
  sheet.ring(px, py, 4, { tone: "bg", width: 3.5 });
  sheet.ring(px, py, 4, { tone: "cyan", width: 2 });
}
