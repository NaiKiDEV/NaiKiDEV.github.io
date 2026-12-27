import { BUFFER, STAGE, type Gpu } from "./gpu.ts";
import { identity, type Mat4 } from "./matrix.ts";
import type { CullSetting } from "./preset.ts";
import { DEPTH_FORMAT } from "./program.ts";
import type { Box } from "./sheet.ts";
import { PICTURES_CODE } from "./pictures-code.ts";
import type { VertexStage } from "./vertex-stage.ts";

export type Origin = "object" | "clip" | "whole";

export interface Space {
  readonly matrix: Mat4;
  readonly origin: Origin;
}

export type Ink = readonly [number, number, number, number];

export interface Look {
  readonly from: Space;
  readonly to?: Space;
  readonly t?: number;
  readonly observer?: Mat4;
  readonly color: Ink;
  readonly back?: Ink;
  readonly culled?: Ink;
  readonly width: number;
  readonly grow?: number;
  readonly range?: readonly [number, number];
  readonly cull?: CullSetting;
  readonly light?: readonly [number, number, number];
  readonly picked?: number;
  readonly pickedInk?: Ink;
  readonly nudge?: number;
  readonly value?: number;
  readonly scheme?: Scheme;
}

export type Scheme = "signed" | "uv" | "tint" | "light" | "distance" | "paint";

const SCHEME: Record<Scheme, number> = { signed: 0, uv: 1, tint: 2, light: 3, distance: 4, paint: 5 };

type Kind = "points" | "edges" | "fill" | "shade" | "beads" | "links" | "hairs";

const KINDS: readonly Kind[] = ["points", "edges", "fill", "shade", "beads", "links", "hairs"];
const SURFACES: readonly Kind[] = ["fill", "shade"];

const SLOT = 512;
const SLOTS = 96;

const BLEND: GPUBlendState = {
  color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
};

const CULL: Record<CullSetting, number> = { none: 0, back: 1, front: 2 };
const ORIGIN: Record<Origin, number> = { object: 0, clip: 1, whole: 2 };
const NONE: Ink = [0, 0, 0, 0];

interface Kit {
  readonly flat: Record<Kind, GPURenderPipeline>;
  readonly solid: Record<Kind, GPURenderPipeline>;
  readonly tags: Record<CullSetting, GPURenderPipeline>;
  readonly tagsNear: Record<CullSetting, GPURenderPipeline>;
}

export interface Backing {
  readonly samples?: number;
  readonly depth?: boolean;
}

export class Pictures {
  private readonly device: GPUDevice;
  private readonly kit: Kit;
  private readonly layout: GPUBindGroupLayout;
  private readonly uniform: GPUBuffer;
  private readonly floats = new Float32Array((SLOT / 4) * SLOTS);
  private readonly words = new Uint32Array(this.floats.buffer);
  private used = 0;
  private stage: VertexStage | null = null;
  private group: GPUBindGroup | null = null;
  private tints: GPUBuffer;
  private retired: GPUBuffer | null = null;

  private constructor(device: GPUDevice, layout: GPUBindGroupLayout, kit: Kit) {
    this.device = device;
    this.layout = layout;
    this.kit = kit;
    this.uniform = device.createBuffer({ size: SLOT * SLOTS, usage: BUFFER.UNIFORM | BUFFER.COPY_DST });
    this.tints = device.createBuffer({ size: 16, usage: BUFFER.STORAGE | BUFFER.COPY_DST });
  }

  static async create(gpu: Gpu, backing: Backing = {}): Promise<Pictures> {
    const { device, format } = gpu;
    const visibility = STAGE.VERTEX | STAGE.FRAGMENT;
    const layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility, buffer: { type: "uniform", hasDynamicOffset: true } },
        { binding: 1, visibility: STAGE.VERTEX, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: STAGE.VERTEX, buffer: { type: "read-only-storage" } },
        { binding: 3, visibility: STAGE.VERTEX, buffer: { type: "read-only-storage" } },
      ],
    });
    const module = device.createShaderModule({ code: PICTURES_CODE });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
    const mark = (kind: Kind, solid: boolean): Promise<GPURenderPipeline> =>
      device.createRenderPipelineAsync({
        layout: pipelineLayout,
        vertex: { module, entryPoint: `${kind}_vs` },
        fragment: { module, entryPoint: `${kind}_fs`, targets: [{ format, blend: BLEND }] },
        primitive: { topology: SURFACES.includes(kind) ? "triangle-list" : "triangle-strip" },
        multisample: { count: backing.samples ?? 1 },
        ...(solid || backing.depth ? { depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: solid && SURFACES.includes(kind), depthCompare: solid ? ("less-equal" as const) : ("always" as const) } } : {}),
      });
    const tag = (cullMode: CullSetting, near: boolean): Promise<GPURenderPipeline> =>
      device.createRenderPipelineAsync({
        layout: pipelineLayout,
        vertex: { module, entryPoint: "tag_vs" },
        fragment: { module, entryPoint: "tag_fs", targets: [{ format: "r32uint" }] },
        primitive: { topology: "triangle-list", cullMode, frontFace: "ccw" },
        ...(near ? { depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: "less" as const } } : {}),
      });
    const sides: readonly CullSetting[] = ["none", "back", "front"];
    const [flat, solid, tags, tagsNear] = await Promise.all([
      Promise.all(KINDS.map((k) => mark(k, false))),
      Promise.all(KINDS.map((k) => mark(k, true))),
      Promise.all(sides.map((c) => tag(c, false))),
      Promise.all(sides.map((c) => tag(c, true))),
    ]);
    const named = <K extends string>(keys: readonly K[], list: readonly GPURenderPipeline[]): Record<K, GPURenderPipeline> =>
      Object.fromEntries(keys.map((k, i) => [k, list[i]!])) as Record<K, GPURenderPipeline>;
    return new Pictures(device, layout, { flat: named(KINDS, flat), solid: named(KINDS, solid), tags: named(sides, tags), tagsNear: named(sides, tagsNear) });
  }

  tint(colors: Float32Array): void {
    if (this.tints.size < colors.byteLength) {
      this.retired = this.tints;
      this.tints = this.device.createBuffer({ size: colors.byteLength, usage: BUFFER.STORAGE | BUFFER.COPY_DST });
      this.group = null;
    }
    this.device.queue.writeBuffer(this.tints, 0, colors as Float32Array<ArrayBuffer>);
  }

  begin(stage: VertexStage): void {
    this.used = 0;
    this.retired?.destroy();
    this.retired = null;
    if (this.stage !== stage) this.group = null;
    this.stage = stage;
  }

  private bind(stage: VertexStage): GPUBindGroup {
    this.group ??= this.device.createBindGroup({
      layout: this.layout,
      entries: [
        { binding: 0, resource: { buffer: this.uniform, size: SLOT } },
        { binding: 1, resource: { buffer: stage.buffer } },
        { binding: 2, resource: { buffer: stage.mesh } },
        { binding: 3, resource: { buffer: this.tints } },
      ],
    });
    return this.group;
  }

  private write(look: Look, box: Box): number {
    const s = this.stage!;
    const at = (SLOT / 4) * this.used;
    const f = this.floats;
    const to = look.to ?? look.from;
    f.set(look.from.matrix, at);
    f.set(to.matrix, at + 16);
    f.set(look.observer ?? identity(), at + 32);
    f.set(look.color, at + 48);
    f.set(look.back ?? look.color, at + 52);
    f.set(look.culled ?? NONE, at + 56);
    f.set(look.pickedInk ?? look.color, at + 60);
    const light = look.light ?? [0.35, 0.8, 0.5];
    const l = Math.hypot(light[0], light[1], light[2]) || 1;
    f.set([light[0] / l, light[1] / l, light[2] / l, 0.3], at + 64);
    f[at + 68] = box.w;
    f[at + 69] = box.h;
    f[at + 70] = look.t ?? 0;
    f[at + 71] = look.width;
    this.words[at + 72] = s.slots;
    this.words[at + 73] = s.tool.plan.position;
    this.words[at + 74] = s.vertices;
    this.words[at + 75] = ORIGIN[look.from.origin] | (ORIGIN[to.origin] << 2);
    f[at + 76] = look.range?.[0] ?? 0;
    f[at + 77] = look.range?.[1] ?? 1e9;
    f[at + 78] = look.grow ?? 1;
    f[at + 79] = look.picked ?? -1;
    this.words[at + 80] = CULL[look.cull ?? "none"];
    f[at + 81] = look.nudge ?? 0;
    this.words[at + 82] = look.value ?? 0;
    this.words[at + 83] = SCHEME[look.scheme ?? "signed"];
    return SLOT * this.used++;
  }

  draw(pass: GPURenderPassEncoder, kind: Kind, box: Box, look: Look, solid = false): void {
    if (!this.stage || this.used >= SLOTS || box.w < 1 || box.h < 1) return;
    const offset = this.write(look, box);
    pass.setViewport(box.x, box.y, box.w, box.h, 0, 1);
    pass.setPipeline((solid ? this.kit.solid : this.kit.flat)[kind]);
    pass.setBindGroup(0, this.bind(this.stage), [offset]);
    const total = this.stage.total;
    if (SURFACES.includes(kind)) pass.draw(total);
    else if (kind !== "edges") {
      const first = Math.max(0, Math.floor(look.range?.[0] ?? 0));
      const last = Math.min(total, Math.ceil(look.range?.[1] ?? total));
      if (last > first) pass.draw(4, last - first, 0, first);
    } else if (look.range) {
      const first = Math.max(0, Math.floor(look.range[0]) * 3);
      const last = Math.min(total, Math.ceil(look.range[1]) * 3);
      if (last > first) pass.draw(4, last - first, 0, first);
    } else pass.draw(4, total);
  }

  tags(pass: GPURenderPassEncoder, box: Box, cull: CullSetting, vertices: number, near = false): void {
    if (!this.stage || this.used >= SLOTS) return;
    const offset = this.write({ from: { matrix: identity(), origin: "clip" }, color: NONE, width: 1 }, box);
    pass.setPipeline((near ? this.kit.tagsNear : this.kit.tags)[cull]);
    pass.setBindGroup(0, this.bind(this.stage), [offset]);
    if (vertices > 0) pass.draw(Math.min(vertices, this.stage.vertices), this.stage.instances);
  }

  flush(): void {
    if (this.used) this.device.queue.writeBuffer(this.uniform, 0, this.floats, 0, (SLOT / 4) * this.used);
  }
}
