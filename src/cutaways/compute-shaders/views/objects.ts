import { type Gpu } from "../../shaders/gpu.ts";
import { compiles, tryAsync } from "../../shaders/probe.ts";
import { DEPTH_FORMAT, type Program } from "../../shaders/program.ts";
import type { Scene } from "../../shaders/scene.ts";
import { OBJECTS } from "./indirect.ts";

const MAP = `
struct MapOut {
  @builtin(position) clip: vec4f,
  @location(0) corner: vec2f,
  @location(1) @interpolate(flat) seen: u32,
}

fn map_corner(i: u32) -> vec2f {
  return vec2f(f32(i & 1u), f32(((i + 1u) / 3u) & 1u)) * 2.0 - 1.0;
}

@vertex fn map_all(@builtin(vertex_index) i: u32, @builtin(instance_index) slot: u32) -> MapOut {
  var out: MapOut;
  let c = map_corner(i);
  out.clip = vec4f((place(slot) + c * 0.2) / 16.0, 0.0, 1.0);
  out.corner = c;
  out.seen = 0u;
  return out;
}

@vertex fn map_seen(@builtin(vertex_index) i: u32, @builtin(instance_index) slot: u32) -> MapOut {
  var out: MapOut;
  let c = map_corner(i);
  out.clip = vec4f((place(drawn.list[slot]) + c * 0.34) / 16.0, 0.0, 1.0);
  out.corner = c;
  out.seen = 1u;
  return out;
}

@fragment fn map_dot(in: MapOut) -> @location(0) vec4f {
  let edge = clamp((1.0 - length(in.corner)) * 3.0, 0.0, 1.0);
  let color = select(vec3f(0.62, 0.65, 0.68), vec3f(0.85, 0.76, 0.63), in.seen == 1u);
  let alpha = edge * select(0.45, 1.0, in.seen == 1u);
  return vec4f(color * alpha, alpha);
}

struct ViewOut {
  @builtin(position) clip: vec4f,
  @location(0) at: vec2f,
}

@vertex fn map_whole(@builtin(vertex_index) i: u32) -> ViewOut {
  var out: ViewOut;
  let c = map_corner(i);
  out.clip = vec4f(c, 0.0, 1.0);
  out.at = c * 16.0;
  return out;
}

@fragment fn map_view(in: ViewOut) -> @location(0) vec4f {
  let alpha = select(0.0, 0.13, in_view(in.at));
  return vec4f(vec3f(0.93, 0.91, 0.87) * alpha, alpha);
}`;

const BLEND: GPUBlendComponent = { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" };

interface Pipelines {
  readonly all: GPURenderPipeline;
  readonly seen: GPURenderPipeline;
  readonly view: GPURenderPipeline;
}

export class ObjectMap {
  private readonly gpu: Gpu;
  private readonly scene: Scene;
  private readonly known = new Map<string, Pipelines | null>();

  constructor(gpu: Gpu, scene: Scene) {
    this.gpu = gpu;
    this.scene = scene;
  }

  async prepare(program: Program): Promise<void> {
    const code = program.source.code;
    if (this.known.has(code)) return;
    const { device } = this.gpu;
    const module = device.createShaderModule({ code: code + MAP });
    let made: Pipelines | null = null;
    if (await compiles(module)) {
      const layout = device.createPipelineLayout({ bindGroupLayouts: [this.scene.g0Layout, this.scene.emptyLayout, this.scene.g2Layout] });
      const make = (vs: string, fs: string): Promise<GPURenderPipeline | null> =>
        tryAsync(device, () =>
          device.createRenderPipelineAsync({
            layout,
            vertex: { module, entryPoint: vs },
            fragment: { module, entryPoint: fs, targets: [{ format: this.gpu.format, blend: { color: BLEND, alpha: BLEND } }] },
            depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: "always" },
          }),
        );
      const [all, seen, view] = await Promise.all([make("map_all", "map_dot"), make("map_seen", "map_dot"), make("map_whole", "map_view")]);
      if (all && seen && view) made = { all, seen, view };
    }
    this.known.set(code, made);
  }

  draw(pass: GPURenderPassEncoder, program: Program, groups: { g0: GPUBindGroup; g2: GPUBindGroup; empty: GPUBindGroup }, indirect: (pass: GPURenderPassEncoder) => void): void {
    const p = this.known.get(program.source.code);
    if (!p) return;
    pass.setPipeline(p.view);
    pass.setBindGroup(0, groups.g0);
    pass.setBindGroup(1, groups.empty);
    pass.setBindGroup(2, groups.g2);
    pass.draw(6);
    pass.setPipeline(p.all);
    pass.draw(6, OBJECTS);
    pass.setPipeline(p.seen);
    indirect(pass);
  }
}
