import { legend as drawLegend, type Mark } from "../../shaders/draft.ts";
import type { Motion } from "../../shaders/motion.ts";
import type { PageFrame } from "../../shaders/page.ts";
import { css } from "../../shaders/palette.ts";
import type { ResolvedScene } from "../../shaders/preset.ts";
import type { Program } from "../../shaders/program.ts";
import type { Row } from "../../shaders/readout.ts";
import type { FrameValues, Groups, Scene as GpuScene } from "../../shaders/scene.ts";
import type { Box, Sheet } from "../../shaders/sheet.ts";
import type { Surface } from "../../shaders/surface.ts";
import type { TextureLook, TextureView } from "../../shaders/texture-view.ts";
import type { V3 } from "../layout.ts";
import type { ComputeRead, ComputeTool } from "./run.ts";
import type { SharedVar } from "./workgroup.ts";

export const PHONE = 560;
export const HEAD = 22;
export const FOOT = 22;

export { inset, mixBox, part, pickFrame, Pixmap, rules, square, title } from "../../shaders/draft.ts";

export interface Draw {
  readonly gpu: GpuScene;
  readonly tool: ComputeTool;
  readonly textures: TextureView;
  readonly surface: Surface;
  readonly area: Box;
  readonly aside: Box;
  readonly phone: boolean;
  readonly scene: ResolvedScene;
  readonly motion: Motion;
  readonly sel: V3;
  readonly group: V3;
  readonly local: V3;
  readonly index: number;
  readonly size: V3;
  readonly dispatch: V3;
  readonly lanes: number;
  readonly count: number;
  readonly read: ComputeRead | null;
  readonly live: boolean;
  readonly values: FrameValues | null;
  readonly focus: ReadonlySet<string>;
}

export interface Scene {
  readonly detail: string;
  readonly events?: boolean;
  readonly moves?: boolean;
  readonly place: "main" | "aside";
  picture(d: Draw): Box;
  enter(m: Motion, time: number): void;
  picked?(m: Motion): void;
  prepare?(program: Program): Promise<void>;
  run?(f: PageFrame): boolean;
  launch?(pass: GPURenderPassEncoder): void;
  collect?(program: Program, groups: Groups, ran: boolean): Promise<void>;
  frame?(pass: GPURenderPassEncoder, d: Draw): void;
  paint(sheet: Sheet, d: Draw): void;
  aside(sheet: Sheet, box: Box, d: Draw): void;
  hit?(d: Draw, x: number, y: number): V3 | null;
  asideHit?(d: Draw, box: Box, x: number, y: number): V3 | null;
  step?(d: Draw, dx: number, dy: number): V3;
  rows(d: Draw): Row[];
  seek?(d: Draw): V3 | null;
  label(d: Draw): string;
}

export function legend(sheet: Sheet, d: Draw, marks: readonly Mark[]): void {
  drawLegend(sheet, d.area, marks);
}

export function drawTexture(pass: GPURenderPassEncoder, d: Draw, box: Box, texture: "result" | "image", look: Omit<TextureLook, "dpr" | "size"> = {}, source?: Box): void {
  const t = texture === "result" ? d.gpu.computeTexture : d.gpu.image;
  if (t) d.textures.draw(pass, d.surface.pixels(box), viewOf(t), { ...look, size: [t.width, t.height], dpr: d.surface.dpr }, source);
}

const views = new WeakMap<GPUTexture, GPUTextureView>();

function viewOf(t: GPUTexture): GPUTextureView {
  let v = views.get(t);
  if (!v) {
    v = t.createView();
    views.set(t, v);
  }
  return v;
}

const HEAT_LOW = [0.14, 0.16, 0.18];
const HEAT_HIGH = [0.85, 0.76, 0.63];

export function shade(v: SharedVar, x: readonly number[], peak: number): number[] {
  if (v.scalar === "f32" && v.width >= 3) return [...x];
  const t = peak ? Math.min(1, Math.abs(x[0]!) / peak) : 0;
  return HEAT_LOW.map((a, i) => a + (HEAT_HIGH[i]! - a) * t);
}

export function memoryRows(d: Draw): number[][] | null {
  const v = d.read?.plan?.vars[0];
  if (!d.read || !v || v.width !== 1 || v.dims.length !== 1) return null;
  const steps = d.read.steps(d.group);
  return steps.length ? steps.map((s) => Array.from({ length: v.count }, (_, i) => d.read!.value(v, s.base, i)[0]!)) : null;
}

export function strips(sheet: Sheet, b: Box, rows: readonly (readonly number[])[], at: number): void {
  const h = Math.min(26, b.h / rows.length);
  rows.forEach((row, r) => {
    const peak = Math.max(1, ...row.map(Math.abs));
    const y = b.y + (r + 1) * h - 3;
    row.forEach((v, i) => sheet.block({ x: b.x + (i / row.length) * b.w, y: y - (Math.abs(v) / peak) * (h - 6), w: Math.max(0.6, b.w / row.length - 0.6), h: (Math.abs(v) / peak) * (h - 6) + 0.6 }, i === at ? "cyan" : "sand", 0.85));
  });
}

export function idRows(d: Draw): Row[] {
  const lit = d.focus.has("ids") ? { tone: "pick" as const } : {};
  const three = (v: V3): string => v.map((n) => String(n).padStart(6)).join("");
  const own = d.read?.ids(d.sel) ?? { global: d.sel, group: d.group, local: d.local, index: d.index };
  return [
    { label: "global id", text: three(own.global), ...lit },
    { label: "workgroup id", text: three(own.group), ...lit },
    { label: "local id", text: three(own.local), ...lit },
    { label: "local index", text: String(own.index).padStart(6), ...lit },
  ];
}

export function sizeRows(d: Draw): Row[] {
  const lit = d.focus.has("workgroups") ? { tone: "pick" as const } : {};
  const three = (v: V3): string => v.map((n) => String(n).padStart(6)).join("");
  return [
    { label: "dispatch", text: three(d.dispatch), ...lit },
    { label: "size", text: three(d.size), ...lit },
    { label: "invocations", text: (d.count * d.lanes).toLocaleString("en-US").padStart(6) },
  ];
}

export function memoryRow(d: Draw, index: number, step = -1): Row[] {
  const v = d.read?.plan?.vars[0];
  const steps = d.read?.steps(d.group) ?? [];
  const s = steps.at(step);
  if (!d.read || !v || !s) return [];
  const x = d.read.value(v, s.base, v.dims.length ? Math.min(index, v.count - 1) : 0);
  const tint = d.focus.has("memory") ? { tone: "pick" as const } : {};
  if (v.width === 1) return [{ label: v.name, text: (v.scalar === "f32" ? x[0]!.toFixed(3) : String(x[0])).padStart(6), ...tint }];
  return [{ label: v.name, text: x.slice(0, 3).map((n) => n.toFixed(2).padStart(6)).join(""), color: v.width >= 3 ? x : null, ...tint }];
}

export function texelRow(d: Draw): Row {
  const r = d.read;
  const lit = d.focus.has("storage") ? { tone: "pick" as const } : {};
  if (!r) return { label: "stored", text: "" };
  const [w, h] = r.texture;
  if (d.sel[0] >= w || d.sel[1] >= h) return { label: "stored", text: "  nothing, returned early", tone: "bad" };
  const at = (d.sel[1] * w + d.sel[0]) * 4;
  const c = [0, 1, 2].map((k) => r.texels[at + k]! / 255);
  return { label: "stored", text: c.map((v) => v.toFixed(2).padStart(6)).join(""), color: c, ...lit };
}

export { css };
