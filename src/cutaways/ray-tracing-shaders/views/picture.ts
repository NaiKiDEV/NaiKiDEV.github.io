import { BUFFER, STAGE, type Gpu } from "../../shaders/gpu.ts";
import type { Box, Sheet } from "../../shaders/sheet.ts";
import type { Surface } from "../../shaders/surface.ts";
import { TextureView } from "../../shaders/texture-view.ts";
import { TEXTURE } from "../scene.ts";
import { onPlane, type Rig } from "../trace.ts";
import { launch, type Tracer } from "../walk.ts";
import type { View } from "./world.ts";

const PLANE = `@group(0) @binding(0) var<uniform> corners: array<vec4f, 4>;
@group(0) @binding(1) var traced: texture_2d<f32>;
@group(0) @binding(2) var smooth_sampler: sampler;

struct Corner {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn plane_vertex(@builtin(vertex_index) i: u32) -> Corner {
  return Corner(corners[i], vec2f(f32(i & 1u), f32(i >> 1u)));
}

@fragment
fn plane_fragment(corner: Corner) -> @location(0) vec4f {
  let step = fwidth(corner.uv) * 0.25;
  var sum = vec3f(0.0);
  for (var i = 0u; i < 4u; i++) {
    let offset = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0;
    sum += textureSampleLevel(traced, smooth_sampler, corner.uv + offset * step, 0.0).rgb;
  }
  return vec4f(sum * 0.25, 1.0);
}
`;

const SLOT = 256;
const SLOTS = 2;
const OFFLINE = 160;
const SLICE_MS = 7;

export class Picture {
  private readonly textures: TextureView;
  private readonly pipeline: GPURenderPipeline;
  private readonly layout: GPUBindGroupLayout;
  private readonly uniform: GPUBuffer;
  private readonly sampler: GPUSampler;
  private readonly device: GPUDevice;
  private group: GPUBindGroup | null = null;
  private held: GPUTexture | null = null;
  private view: GPUTextureView | null = null;
  private used = 0;

  private constructor(gpu: Gpu, textures: TextureView, pipeline: GPURenderPipeline, layout: GPUBindGroupLayout) {
    this.device = gpu.device;
    this.textures = textures;
    this.pipeline = pipeline;
    this.layout = layout;
    this.uniform = gpu.device.createBuffer({ size: SLOT * SLOTS, usage: BUFFER.UNIFORM | BUFFER.COPY_DST });
    this.sampler = gpu.device.createSampler({ magFilter: "linear", minFilter: "linear" });
  }

  static async create(gpu: Gpu): Promise<Picture> {
    const { device } = gpu;
    const module = device.createShaderModule({ code: PLANE });
    const layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE.VERTEX, buffer: { type: "uniform", hasDynamicOffset: true } },
        { binding: 1, visibility: STAGE.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 2, visibility: STAGE.FRAGMENT, sampler: { type: "filtering" } },
      ],
    });
    const [textures, pipeline] = await Promise.all([
      TextureView.create(gpu),
      device.createRenderPipelineAsync({
        layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
        vertex: { module },
        fragment: { module, targets: [{ format: gpu.format }] },
        primitive: { topology: "triangle-strip" },
      }),
    ]);
    return new Picture(gpu, textures, pipeline, layout);
  }

  begin(traced: GPUTexture): void {
    this.textures.begin(null);
    this.used = 0;
    if (this.held === traced) return;
    this.held = traced;
    this.view = traced.createView();
    this.group = this.device.createBindGroup({
      layout: this.layout,
      entries: [
        { binding: 0, resource: { buffer: this.uniform, size: 64 } },
        { binding: 1, resource: this.view },
        { binding: 2, resource: this.sampler },
      ],
    });
  }

  flat(pass: GPURenderPassEncoder, surface: Surface, box: Box, crop: Box, smooth: boolean): void {
    this.textures.draw(pass, surface.pixels(box), this.view!, { size: [this.held!.width, this.held!.height], dpr: surface.dpr, smooth }, crop);
  }

  plane(pass: GPURenderPassEncoder, surface: Surface, view: View, rig: Rig, distance: number): void {
    if (this.used >= SLOTS) return;
    const corners = ([[0, 0], [1, 0], [0, 1], [1, 1]] as const).flatMap(([u, v]) => [...view.clip(onPlane(rig, u, v, distance))]);
    this.device.queue.writeBuffer(this.uniform, this.used * SLOT, new Float32Array(corners));
    const b = surface.pixels(view.box);
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group, [this.used * SLOT]);
    pass.setViewport(b.x, b.y, b.w, b.h, 0, 1);
    pass.draw(4);
    this.used++;
  }

  flush(): void {
    this.textures.flush();
  }
}

export class DrawnPicture {
  private readonly canvas = document.createElement("canvas");
  private readonly ctx = this.canvas.getContext("2d")!;
  private readonly tracer: Tracer;
  private readonly onRow: () => void;
  private row = OFFLINE;
  private time = -1;
  private timer = 0;

  constructor(tracer: Tracer, onRow: () => void) {
    this.tracer = tracer;
    this.onRow = onRow;
    this.canvas.width = this.canvas.height = OFFLINE;
  }

  start(time: number): void {
    if (this.time === time) return;
    this.time = time;
    this.row = 0;
    window.clearTimeout(this.timer);
    this.next();
  }

  private next(): void {
    const from = performance.now();
    const line = this.ctx.createImageData(OFFLINE, 1);
    while (this.row < OFFLINE && performance.now() - from < SLICE_MS) {
      for (let x = 0; x < OFFLINE; x++) {
        const c = launch(this.tracer, x, this.row, [OFFLINE, OFFLINE], this.time);
        for (let k = 0; k < 3; k++) line.data[x * 4 + k] = Math.round(Math.min(1, c[k]!) * 255);
        line.data[x * 4 + 3] = 255;
      }
      this.ctx.putImageData(line, 0, this.row);
      this.row++;
    }
    this.onRow();
    if (this.row < OFFLINE) this.timer = window.setTimeout(() => this.next(), 16);
  }

  draw(sheet: Sheet, box: Box, crop: Box): void {
    const k = OFFLINE / TEXTURE[0];
    sheet.ctx.imageSmoothingEnabled = true;
    sheet.ctx.drawImage(this.canvas, crop.x * k, crop.y * k, crop.w * k, crop.h * k, box.x, box.y, box.w, box.h);
  }
}
