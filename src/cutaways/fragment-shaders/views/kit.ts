import type { Motion } from "../../shaders/motion.ts";
import type { PageFrame } from "../../shaders/page.ts";
import { ink, type Tone } from "../../shaders/palette.ts";
import { zoomTo } from "../../shaders/pipeline/draw.ts";
import type { PipelineKit } from "../../shaders/pipeline/kit.ts";
import { pictureTextures, pictureValues, type PictureLook } from "../../shaders/pipeline/picture.ts";
import type { PipelineRead } from "../../shaders/pipeline/stages.ts";
import type { ResolvedScene } from "../../shaders/preset.ts";
import type { Probe } from "../../shaders/probe.ts";
import type { Program } from "../../shaders/program.ts";
import type { Box, Sheet } from "../../shaders/sheet.ts";
import type { Surface } from "../../shaders/surface.ts";
import { scaling } from "../../shaders/matrix.ts";
import type { Corner, Corners, Plan, PlanSpec, Point, View } from "../patch.ts";
import type { Region, RegionRead, Slot } from "./readback.ts";
import type { Samples } from "./samples.ts";
import type { Outputs } from "./shade.ts";

export interface FragmentRead {
  readonly probe: Probe;
  readonly pipeline: PipelineRead;
  readonly loupe: RegionRead | null;
  readonly region: RegionRead | null;
  readonly loupeSamples: Samples | null;
  readonly samples: Samples | null;
  readonly shown: Slot | null;
  readonly visible: readonly Slot[];
  readonly outputs: Outputs;
  readonly shaded: (Float32Array | null)[][] | null;
  readonly offset: Point;
  readonly clip: (vertex: number) => Corner;
}

export interface Draw {
  readonly kit: PipelineKit;
  readonly surface: Surface;
  readonly plan: Plan;
  readonly view: View;
  readonly scene: ResolvedScene;
  readonly motion: Motion;
  readonly at: Point | null;
  readonly pick: Point | null;
  readonly read: FragmentRead | null;
  readonly live: boolean;
  readonly focus: ReadonlySet<string>;
  readonly phone: boolean;
  readonly source: string;
  readonly redraw: () => void;
}

export interface Scene {
  readonly detail: string | null;
  readonly plan: PlanSpec;
  readonly rows?: number;
  readonly samples?: boolean;
  layout?(width: number, height: number, dpr: number): Plan;
  enter(m: Motion): void;
  region?(d: Draw): Region | null;
  collect?(program: Program): Promise<void>;
  seek?(read: FragmentRead, d: Draw): Point | null | undefined;
  prepare?(program: Program): Promise<void>;
  inspect?(read: FragmentRead, d: Draw): Promise<void>;
  encode?(f: PageFrame, d: Draw): void;
  frame(pass: GPURenderPassEncoder, d: Draw): void;
  paint(sheet: Sheet, d: Draw): void;
  hit?(d: Draw, x: number, y: number): Point | null;
  aside?(sheet: Sheet, box: Box, d: Draw): void;
  label?(d: Draw): string;
}

export function zoomIn(m: Motion): void {
  m.go("zoom", 1, 900, { from: 0 });
}

export function picture(pass: GPURenderPassEncoder, d: Draw, box: Box, source: Box, look: Omit<PictureLook, "dpr">, textures?: GPUTextureView[]): void {
  const full = d.kit.full;
  if (!full || look.alpha === 0) return;
  d.kit.painter.draw(pass, d.surface.pixels(box), source, pictureValues({ ...look, dpr: d.surface.dpr, depths: d.kit.depths }, d.scene), textures ?? pictureTextures(full, d.kit.blankWaves));
}

export function drawView(pass: GPURenderPassEncoder, d: Draw, alpha = 1): void {
  picture(pass, d, d.plan.picture, d.view.source, { mode: "layers", amount: 1, alpha });
}

export function wholeSource(d: Draw): Box {
  return { x: 0, y: 0, w: d.plan.target[0], h: d.plan.target[1] };
}

const CLIP = { matrix: scaling(1), origin: "clip" as const };

export interface EdgeLook {
  readonly box?: Box;
  readonly source?: Box;
  readonly alpha?: number;
  readonly back?: number;
  readonly width?: number;
  readonly picked?: boolean;
  readonly only?: boolean;
}

export function drawEdges(pass: GPURenderPassEncoder, d: Draw, look: EdgeLook = {}): void {
  if (!d.kit.stage) return;
  const box = d.surface.pixels(look.box ?? d.plan.picture);
  const observer = zoomTo(look.source ?? d.view.source, d.plan.target[0], d.plan.target[1]);
  const base = { from: CLIP, observer, cull: d.scene.cull };
  const width = (look.width ?? 1) * (d.phone ? 0.7 : 1) * d.surface.dpr;
  if (!look.only) d.kit.pictures.draw(pass, "edges", box, { ...base, color: ink("text", look.alpha ?? 0.5), back: ink("violet", look.back ?? 0.3), width });
  const triangle = d.read?.shown?.triangle ?? -1;
  if (look.picked !== false && triangle >= 0 && d.live) d.kit.pictures.draw(pass, "edges", box, { ...base, color: ink("cyan"), back: ink("cyan"), width: width * 1.6, range: [triangle, triangle + 1] });
}

export function spot(d: Draw, x: number, y: number): [number, number] {
  const { picture: p } = d.plan;
  const { source, scale } = d.view;
  return [p.x + (x - source.x) * scale, p.y + (y - source.y) * scale];
}

export function tile(d: Draw, x: number, y: number, span = 1): Box {
  const [px, py] = spot(d, x, y);
  return { x: px, y: py, w: span * d.view.scale, h: span * d.view.scale };
}

export function inset(b: Box, by: number): Box {
  return { x: b.x + by, y: b.y + by, w: Math.max(0, b.w - by * 2), h: Math.max(0, b.h - by * 2) };
}

export function screenCorner(clip: Corner, target: Point): Corner {
  const w = clip[3] || 1;
  return [((clip[0] / w + 1) / 2) * target[0], ((1 - clip[1] / w) / 2) * target[1], clip[2] / w, w];
}

export function cornersOf(d: Draw, triangle: number): Corners {
  const at = (k: number): Corner => screenCorner(d.read!.clip(triangle * 3 + k), d.plan.target);
  return [at(0), at(1), at(2)];
}

export function title(sheet: Sheet, x: number, name: string, note = "", y = 11): void {
  sheet.text(name, x, y, { size: 12.5 });
  if (note) sheet.text(note, x + sheet.measure(name, 12.5) + 9, y, { tone: "muted" });
}

export interface Mark {
  readonly mark: "fill" | "hatch" | "dot" | "ring" | "line" | "dash" | "frame";
  readonly tone: Tone;
  readonly text: string;
}

export function legend(sheet: Sheet, x: number, y: number, marks: readonly Mark[]): void {
  let at = x;
  for (const m of marks) {
    const b = { x: at, y: y - 9, w: 10, h: 10 };
    const mid = b.y + 5;
    if (m.mark === "fill") sheet.block(b, m.tone, 0.55);
    else if (m.mark === "hatch") {
      sheet.hatch(b, m.tone, 0.9, 4);
      sheet.frame(b, { tone: m.tone, alpha: 0.6 });
    } else if (m.mark === "dot") sheet.dot(at + 5, mid, 3, m.tone);
    else if (m.mark === "ring") sheet.ring(at + 5, mid, 3.4, { tone: m.tone, width: 1.2 });
    else if (m.mark === "frame") sheet.frame(b, { tone: m.tone, width: 1.5 });
    else sheet.line([[at, mid], [at + 11, mid]], { tone: m.tone, width: 1.5, ...(m.mark === "dash" ? { dash: [3, 2.5] } : {}) });
    sheet.text(m.text, at + 16, y, { tone: "muted" });
    at += 16 + sheet.measure(m.text) + 18;
  }
}

export function foot(d: Draw): number {
  return d.plan.picture.y + d.plan.picture.h + 16;
}

export function markPick(sheet: Sheet, d: Draw): void {
  if (!d.at) return;
  const { picture: p } = d.plan;
  sheet.clip(p, () => {
    const b = tile(d, d.at![0], d.at![1]);
    if (d.view.scale >= 8) {
      sheet.frame(inset(b, 1), { tone: "bg", width: 4 });
      sheet.frame(inset(b, 1), { tone: "cyan", width: 2 });
      return;
    }
    const x = b.x + b.w / 2;
    const y = b.y + b.h / 2;
    sheet.frame({ x: x - 5, y: y - 5, w: 10, h: 10 }, { tone: "bg", width: 3.5, alpha: 0.7 });
    sheet.frame({ x: x - 5, y: y - 5, w: 10, h: 10 }, { tone: "cyan", width: 1.5 });
  });
}

export function mapBox(d: Draw): Box {
  const side = d.plan.side!;
  const ratio = d.plan.target[0] / d.plan.target[1];
  const h = Math.min(side.h * 0.34, side.w / ratio);
  return { x: side.x, y: side.y, w: h * ratio, h };
}

export function drawMap(pass: GPURenderPassEncoder, d: Draw): void {
  if (d.plan.side) picture(pass, d, mapBox(d), wholeSource(d), { mode: "layers", amount: 1 });
}

export function paintMap(sheet: Sheet, d: Draw): Box | null {
  const side = d.plan.side;
  if (!side) return null;
  const b = mapBox(d);
  const k = b.w / d.plan.target[0];
  const s = d.view.source;
  title(sheet, side.x, "Whole target");
  sheet.frame(b, { tone: "line-strong" });
  sheet.frame({ x: b.x + s.x * k, y: b.y + s.y * k, w: s.w * k, h: s.h * k }, { tone: "text", alpha: 0.9 });
  const top = b.y + b.h + 30;
  return { x: side.x, y: top, w: side.w, h: side.y + side.h - top };
}

export function eachCell(d: Draw, draw: (x: number, y: number, i: number) => void): void {
  const r = d.read?.region?.region;
  if (!r) return;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) draw(r.x + x, r.y + y, y * r.w + x);
}
