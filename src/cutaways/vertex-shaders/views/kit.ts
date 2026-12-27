import type { Gpu } from "../../shaders/gpu.ts";
import type { V4 } from "../../shaders/matrix.ts";
import type { Motion } from "../../shaders/motion.ts";
import { Painter } from "../../shaders/painter.ts";
import { ink } from "../../shaders/palette.ts";
import type { PipelineKit } from "../../shaders/pipeline/kit.ts";
import { PICTURE_CODE, pictureTextures, pictureValues } from "../../shaders/pipeline/picture.ts";
import { Pictures, type Backing, type Ink, type Look, type Space } from "../../shaders/pictures.ts";
import type { ResolvedScene } from "../../shaders/preset.ts";
import type { FrameValues, Groups } from "../../shaders/scene.ts";
import type { Box, Sheet } from "../../shaders/sheet.ts";
import type { Surface } from "../../shaders/surface.ts";
import type { Canvas } from "../spaces.ts";
import type { Bones } from "./bones.ts";
import type { VertexRead } from "./read.ts";
import type { RecordSpec } from "./records.ts";

export const BACKING: Backing = { samples: 4, depth: true };

export interface Tools {
  readonly pictures: Pictures;
  readonly painter: Painter;
  readonly pipeline: PipelineKit;
  readonly bones: Bones;
}

export async function makeTools(gpu: Gpu, pipeline: PipelineKit, bones: Bones): Promise<Tools> {
  const [pictures, painter] = await Promise.all([Pictures.create(gpu, BACKING), Painter.create(gpu, PICTURE_CODE, BACKING)]);
  return { pictures, painter, pipeline, bones };
}

export interface Records {
  readonly spec: RecordSpec;
  readonly data: ArrayBuffer;
}

export interface Draw {
  readonly tools: Tools | null;
  readonly surface: Surface;
  readonly canvas: Canvas;
  readonly scene: ResolvedScene;
  readonly groups: Groups | null;
  readonly values: FrameValues;
  readonly motion: Motion;
  readonly read: VertexRead | null;
  readonly live: boolean;
  readonly vertex: number;
  readonly focus: ReadonlySet<string>;
  readonly bounds: readonly V4[];
  readonly vertices: number;
  readonly phone: boolean;
  readonly entry: string;
  readonly records: Records | null;
  readonly slot: (name: string) => number;
  readonly compare: { readonly view: GPUTextureView; readonly fragments: number } | null;
}

export interface Panel {
  readonly box: Box;
  readonly space: Space;
}

export interface Scene {
  enter(m: Motion): void;
  frame?(pass: GPURenderPassEncoder, d: Draw): void;
  paint(sheet: Sheet, d: Draw): void;
  panels(d: Draw): readonly Panel[];
  hit?(d: Draw, x: number, y: number): number;
  label?(d: Draw): string;
}

export const LINE = ink("text", 0.42);
export const FACE: Ink = [0.115, 0.124, 0.133, 1];
export const BACK: Ink = [0.085, 0.092, 0.1, 1];

export function whole(d: Draw): Box {
  return { x: 0, y: 0, w: d.canvas.w, h: d.canvas.h };
}

export function scissor(pass: GPURenderPassEncoder, d: Draw, box: Box | null): void {
  const b = d.surface.pixels(box ?? whole(d));
  pass.setScissorRect(b.x, b.y, Math.max(0, b.w), Math.max(0, b.h));
}

export interface MeshLook {
  readonly to?: Space;
  readonly t?: number;
  readonly face?: Ink | null;
  readonly line?: Ink;
  readonly width?: number;
  readonly nudge?: number;
  readonly cull?: ResolvedScene["cull"];
}

export function drawMesh(pass: GPURenderPassEncoder, d: Draw, from: Space, look: MeshLook = {}): void {
  const p = d.tools!.pictures;
  const box = d.surface.pixels(whole(d));
  const base: Pick<Look, "from" | "to" | "t"> = { from, ...(look.to ? { to: look.to } : {}), t: look.t ?? 0 };
  const face = look.face === undefined ? FACE : look.face;
  if (face) p.draw(pass, "fill", box, { ...base, color: face, back: BACK, width: 1 }, true);
  const line = look.line ?? LINE;
  p.draw(pass, "edges", box, { ...base, color: line, back: [line[0], line[1], line[2], line[3] * 0.6], width: (look.width ?? 0.9) * d.surface.dpr, nudge: look.nudge ?? 0.004, ...(look.cull ? { cull: look.cull } : {}) }, face !== null);
}

export function markVertex(pass: GPURenderPassEncoder, d: Draw, from: Space, look: { to?: Space; t?: number; size?: number } = {}): void {
  if (d.vertex < 0) return;
  const box = d.surface.pixels(whole(d));
  const base = { from, ...(look.to ? { to: look.to } : {}), t: look.t ?? 0, range: [d.vertex, d.vertex + 1] as const };
  const size = (look.size ?? 3.6) * d.surface.dpr;
  d.tools!.pictures.draw(pass, "points", box, { ...base, color: ink("bg"), width: size + 1.6 * d.surface.dpr });
  d.tools!.pictures.draw(pass, "points", box, { ...base, color: ink("cyan"), width: size });
}

export function markTriangle(pass: GPURenderPassEncoder, d: Draw, from: Space, look: { to?: Space; t?: number; width?: number } = {}): void {
  if (d.vertex < 0) return;
  const t = Math.floor(d.vertex / 3);
  const cyan = ink("cyan");
  d.tools!.pictures.draw(pass, "edges", d.surface.pixels(whole(d)), {
    from,
    ...(look.to ? { to: look.to } : {}),
    t: look.t ?? 0,
    color: cyan,
    back: cyan,
    width: (look.width ?? 1.5) * d.surface.dpr,
    range: [t, t + 1],
  });
}

export function depthOnly(pass: GPURenderPassEncoder, d: Draw, space: Space): void {
  d.tools!.pictures.draw(pass, "fill", d.surface.pixels(whole(d)), { from: space, color: [0, 0, 0, 0], width: 1 }, true);
}

function crop(d: Draw, box: Box): { box: Box; source: Box } | null {
  const x0 = Math.max(0, box.x);
  const y0 = Math.max(0, box.y);
  const x1 = Math.min(d.surface.width, box.x + box.w);
  const y1 = Math.min(d.surface.height, box.y + box.h);
  if (x1 <= x0 || y1 <= y0) return null;
  const sx = d.values.width / box.w;
  const sy = d.values.height / box.h;
  return { box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, source: { x: (x0 - box.x) * sx, y: (y0 - box.y) * sy, w: (x1 - x0) * sx, h: (y1 - y0) * sy } };
}

export function drawImage(pass: GPURenderPassEncoder, d: Draw, box: Box, alpha = 1, color?: GPUTextureView): void {
  const full = d.tools!.pipeline.full;
  const part = crop(d, box);
  if (!full || !part || alpha <= 0) return;
  const textures = pictureTextures(full, d.tools!.pipeline.blankWaves);
  if (color) textures[0] = color;
  d.tools!.painter.draw(
    pass,
    d.surface.pixels(part.box),
    part.source,
    pictureValues({ mode: "layers", amount: 1, dpr: d.surface.dpr, alpha }, d.scene),
    textures,
  );
}

const masks = new WeakMap<Pictures, object>();

export function tintOnce(d: Draw, key: object, make: () => Float32Array): void {
  const pictures = d.tools!.pictures;
  if (masks.get(pictures) === key) return;
  masks.set(pictures, key);
  pictures.tint(make());
}

export function mixSpots(a: readonly number[], b: readonly number[], t: number): [number, number] {
  return [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t];
}
