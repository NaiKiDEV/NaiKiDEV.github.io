import { BUFFER, STAGE, type Gpu } from "./gpu.ts";
import type { Backing } from "./pictures.ts";
import { DEPTH_FORMAT } from "./program.ts";
import type { Box } from "./sheet.ts";

export type TextureKind = "float" | "uint" | "depth";

export interface PainterSpec {
  readonly code: string;
  readonly textures: readonly TextureKind[];
  readonly buffer?: boolean;
  readonly values?: number;
}

const SLOT = 512;
const SLOTS = 64;

const BLEND: GPUBlendState = {
  color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
  alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
};

function moduleCode(spec: PainterSpec): string {
  const kinds: Record<TextureKind, string> = { float: "texture_2d<f32>", uint: "texture_2d<u32>", depth: "texture_depth_2d" };
  return `struct Painter {
  source: vec4f,
  view: vec4f,
  values: array<vec4f, ${spec.values ?? 12}>,
}
@group(0) @binding(0) var<uniform> P: Painter;
${spec.buffer ? "@group(0) @binding(1) var<storage, read> data: array<u32>;" : ""}
${spec.textures.map((t, i) => `@group(1) @binding(${i}) var tex${i}: ${kinds[t]};`).join("\n")}

fn over(top: vec4f, under: vec4f) -> vec4f {
  return top + under * (1.0 - top.a);
}

fn tint(color: vec3f, alpha: f32) -> vec4f {
  return vec4f(color * alpha, alpha);
}

fn soft(distance: f32, width: f32) -> f32 {
  return clamp(0.5 - distance / max(width, 0.0001), 0.0, 1.0);
}

fn hatch(at: vec2f, gap: f32, thick: f32) -> f32 {
  let k = fract((at.x + at.y) / gap) * gap;
  return select(0.0, 1.0, k < thick);
}

${spec.code}

@vertex
fn painter_vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn painter_fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let scale = P.source.zw / P.view.zw;
  let n = clamp(i32(ceil(max(scale.x, scale.y))) + 1, 2, 4);
  var sum = vec4f(0.0);
  for (var y = 0; y < n; y++) {
    for (var x = 0; x < n; x++) {
      let offset = (vec2f(f32(x), f32(y)) + 0.5) / f32(n) - 0.5;
      let screen = at.xy + offset - P.view.xy;
      sum += picture(P.source.xy + screen * scale, screen, 1.0 / scale.x);
    }
  }
  return sum / f32(n * n);
}
`;
}

export class Painter {
  private readonly device: GPUDevice;
  private readonly pipeline: GPURenderPipeline;
  private readonly layout0: GPUBindGroupLayout;
  private readonly layout1: GPUBindGroupLayout;
  private readonly uniform: GPUBuffer;
  private readonly staged = new Float32Array((SLOT / 4) * SLOTS);
  private readonly groups = new Map<string, GPUBindGroup>();
  private readonly ids = new WeakMap<object, number>();
  private nextId = 1;
  private used = 0;
  private group0: GPUBindGroup | null = null;
  private data: GPUBuffer | null = null;

  private constructor(device: GPUDevice, pipeline: GPURenderPipeline, layout0: GPUBindGroupLayout, layout1: GPUBindGroupLayout) {
    this.device = device;
    this.pipeline = pipeline;
    this.layout0 = layout0;
    this.layout1 = layout1;
    this.uniform = device.createBuffer({ size: SLOT * SLOTS, usage: BUFFER.UNIFORM | BUFFER.COPY_DST });
  }

  static async create(gpu: Gpu, spec: PainterSpec, backing: Backing = {}): Promise<Painter> {
    const { device } = gpu;
    const layout0 = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE.FRAGMENT, buffer: { type: "uniform", hasDynamicOffset: true } },
        ...(spec.buffer ? [{ binding: 1, visibility: STAGE.FRAGMENT, buffer: { type: "read-only-storage" as const } }] : []),
      ],
    });
    const samples: Record<TextureKind, GPUTextureSampleType> = { float: "unfilterable-float", uint: "uint", depth: "depth" };
    const layout1 = device.createBindGroupLayout({ entries: spec.textures.map((t, binding) => ({ binding, visibility: STAGE.FRAGMENT, texture: { sampleType: samples[t] } })) });
    const module = device.createShaderModule({ code: moduleCode(spec) });
    const pipeline = await device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout0, layout1] }),
      vertex: { module, entryPoint: "painter_vs" },
      fragment: { module, entryPoint: "painter_fs", targets: [{ format: gpu.format, blend: BLEND }] },
      primitive: { topology: "triangle-list" },
      multisample: { count: backing.samples ?? 1 },
      ...(backing.depth ? { depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: "always" as const } } : {}),
    });
    return new Painter(device, pipeline, layout0, layout1);
  }

  begin(): void {
    this.used = 0;
  }

  feed(buffer: GPUBuffer): void {
    if (this.data === buffer) return;
    this.data = buffer;
    this.group0 = null;
  }

  private bind0(): GPUBindGroup {
    if (!this.group0) {
      this.group0 = this.device.createBindGroup({
        layout: this.layout0,
        entries: [{ binding: 0, resource: { buffer: this.uniform, size: SLOT } }, ...(this.data ? [{ binding: 1, resource: { buffer: this.data } }] : [])],
      });
    }
    return this.group0;
  }

  private bind1(views: readonly GPUTextureView[]): GPUBindGroup {
    const key = views
      .map((v) => {
        let id = this.ids.get(v);
        if (id === undefined) {
          id = this.nextId++;
          this.ids.set(v, id);
        }
        return id;
      })
      .join(",");
    let g = this.groups.get(key);
    if (!g) {
      if (this.groups.size > 24) this.groups.clear();
      g = this.device.createBindGroup({ layout: this.layout1, entries: views.map((resource, binding) => ({ binding, resource })) });
      this.groups.set(key, g);
    }
    return g;
  }

  draw(pass: GPURenderPassEncoder, box: Box, source: Box, values: readonly (readonly number[])[], views: readonly GPUTextureView[]): void {
    if (this.used >= SLOTS || box.w < 1 || box.h < 1) return;
    const at = (SLOT / 4) * this.used;
    this.staged.set([source.x, source.y, source.w, source.h, box.x, box.y, box.w, box.h], at);
    values.forEach((v, i) => this.staged.set(v, at + 8 + i * 4));
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bind0(), [SLOT * this.used]);
    pass.setBindGroup(1, this.bind1(views));
    pass.setViewport(box.x, box.y, box.w, box.h, 0, 1);
    pass.draw(3);
    this.used++;
  }

  flush(): void {
    if (this.used) this.device.queue.writeBuffer(this.uniform, 0, this.staged, 0, (SLOT / 4) * this.used);
  }
}
