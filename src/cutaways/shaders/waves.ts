import { BUFFER, STAGE, TEXTURE, mapped, rowPitch, staging } from "./gpu.ts";
import type { PageFrame } from "./page.ts";
import { compiles, tryAsync } from "./probe.ts";
import { DEPTH_FORMAT, type Program } from "./program.ts";
import { VERTEX_LAYOUT, type Scene } from "./scene.ts";
import { markBranch, wrapFragment } from "./wgsl-shape.ts";

export function waveModule(source: string, subgroups: boolean): string | null {
  const wrap = wrapFragment(source);
  if (!wrap) return null;
  const marked = markBranch(wrap.code, wrap.shape, "wave_side");
  const lanes = subgroups ? ["@builtin(subgroup_invocation_id) wave_lane: u32", "@builtin(subgroup_size) wave_size: u32"] : [];
  return [
    subgroups ? "enable subgroups;" : "",
    "var<private> wave_side: u32 = 0u;",
    marked,
    "@group(3) @binding(0) var<storage, read_write> wave_count: atomic<u32>;",
    "@fragment",
    `fn wave_main(${[...wrap.signature, ...lanes].join(", ")}) -> @location(0) vec4u {`,
    "  let wave_order = atomicAdd(&wave_count, 1u);",
    `  let wave_at = u32(${wrap.position}.y) * 65536u + u32(${wrap.position}.x);`,
    `  ${wrap.call}`,
    ...(subgroups
      ? [
          "  let wave_key = (subgroupMin(wave_at) ^ (subgroupMax(wave_at) * 31u)) & 0xffffffu;",
          "  let wave_mask = subgroupOr(wave_side);",
          "  return vec4u(wave_order + 1u, wave_key + 1u, wave_lane | (wave_size << 8u) | (wave_mask << 16u) | (wave_side << 20u), 0u);",
        ]
      : ["  return vec4u(wave_order + 1u, 0u, wave_side << 20u, 0u);"]),
    "}",
  ].join("\n");
}

export interface Lane {
  readonly x: number;
  readonly y: number;
  readonly lane: number;
  readonly side: number;
}

export interface WaveRead {
  readonly width: number;
  readonly height: number;
  readonly data: Uint32Array;
  readonly size: number;
  readonly groups: number;
  readonly mixed: number;
  readonly fragments: number;
  lanes(key: number): Lane[];
  at(x: number, y: number): { key: number; mask: number; side: number };
}

export function readWaves(data: Uint32Array, width: number, height: number): WaveRead {
  const seen = new Map<number, number>();
  let size = 0;
  let fragments = 0;
  for (let i = 0; i < width * height; i++) {
    const key = data[i * 4 + 1]!;
    if (data[i * 4]) fragments++;
    if (!key) continue;
    seen.set(key, (data[i * 4 + 2]! >> 16) & 15);
    size = Math.max(size, (data[i * 4 + 2]! >> 8) & 255);
  }
  let mixed = 0;
  for (const mask of seen.values()) if (mask === 3) mixed++;
  return {
    width,
    height,
    data,
    size,
    groups: seen.size,
    mixed,
    fragments,
    lanes(key) {
      const out: Lane[] = [];
      for (let i = 0; i < width * height; i++) {
        if (key && data[i * 4 + 1] === key) out.push({ x: i % width, y: Math.floor(i / width), lane: data[i * 4 + 2]! & 255, side: (data[i * 4 + 2]! >> 20) & 15 });
      }
      return out.sort((a, b) => a.lane - b.lane);
    },
    at(x, y) {
      const i = (y * width + x) * 4;
      return { key: data[i + 1] ?? 0, mask: ((data[i + 2] ?? 0) >> 16) & 15, side: ((data[i + 2] ?? 0) >> 20) & 15 };
    },
  };
}

export class WaveTool {
  readonly scene: Scene;
  private readonly subgroups: boolean;
  private readonly layout: GPUBindGroupLayout;
  private readonly counter: GPUBuffer;
  private readonly group: GPUBindGroup;
  private readonly pipelines = new Map<string, GPURenderPipeline | null>();
  texture: GPUTexture | null = null;
  view: GPUTextureView | null = null;
  private depth: GPUTexture | null = null;

  constructor(scene: Scene, subgroups: boolean) {
    const device = scene.device;
    this.scene = scene;
    this.subgroups = subgroups;
    this.layout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: STAGE.FRAGMENT, buffer: { type: "storage" } }] });
    this.counter = device.createBuffer({ size: 16, usage: BUFFER.STORAGE | BUFFER.COPY_DST });
    this.group = device.createBindGroup({ layout: this.layout, entries: [{ binding: 0, resource: { buffer: this.counter } }] });
  }

  private key(program: Program): string {
    return `${program.scene.cull} ${program.scene.depth} ${program.scene.depthWrite} ${program.source.code}`;
  }

  ready(program: Program): boolean {
    return this.pipelines.has(this.key(program));
  }

  async prepare(program: Program): Promise<boolean> {
    const key = this.key(program);
    if (this.pipelines.has(key)) return this.pipelines.get(key) !== null;
    const device = this.scene.device;
    let made: GPURenderPipeline | null = null;
    for (const subgroups of this.subgroups ? [true, false] : [false]) {
      const code = waveModule(program.source.code, subgroups);
      if (!code) break;
      const module = device.createShaderModule({ code });
      if (!(await compiles(module))) continue;
      const layout = device.createPipelineLayout({ bindGroupLayouts: [this.scene.g0Layout, this.scene.emptyLayout, this.scene.g2Layout, this.layout] });
      made = await tryAsync(device, () =>
        device.createRenderPipelineAsync({
          layout,
          vertex: { module: program.module, buffers: [VERTEX_LAYOUT] },
          fragment: { module, entryPoint: "wave_main", targets: [{ format: "rgba32uint" }] },
          primitive: { topology: "triangle-list", cullMode: program.scene.cull, frontFace: "ccw" },
          depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: program.scene.depthWrite, depthCompare: program.scene.depth },
        }),
      );
      if (made) break;
    }
    this.pipelines.set(key, made);
    return made !== null;
  }

  encode(f: PageFrame): boolean {
    const pipeline = this.pipelines.get(this.key(f.program));
    if (!pipeline || !f.scene.mesh) return false;
    const device = this.scene.device;
    if (!this.texture || this.texture.width !== f.width || this.texture.height !== f.height) {
      this.texture?.destroy();
      this.depth?.destroy();
      this.texture = device.createTexture({ size: [f.width, f.height], format: "rgba32uint", usage: TEXTURE.RENDER_ATTACHMENT | TEXTURE.TEXTURE_BINDING | TEXTURE.COPY_SRC });
      this.view = this.texture.createView();
      this.depth = device.createTexture({ size: [f.width, f.height], format: DEPTH_FORMAT, usage: TEXTURE.RENDER_ATTACHMENT });
    }
    device.queue.writeBuffer(this.counter, 0, new Uint32Array(4));
    const pass = f.encoder.beginRenderPass({
      colorAttachments: [{ view: this.view!, loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
      depthStencilAttachment: { view: this.depth!.createView(), depthLoadOp: "clear", depthStoreOp: "discard", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "discard" },
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, f.groups.g0);
    pass.setBindGroup(1, f.groups.empty);
    pass.setBindGroup(2, f.groups.g2);
    pass.setBindGroup(3, this.group);
    pass.setVertexBuffer(0, f.scene.mesh.buffer);
    pass.draw(f.scene.mesh.count, f.program.scene.instances);
    pass.end();
    return true;
  }

  async read(): Promise<WaveRead | null> {
    const t = this.texture;
    if (!t) return null;
    const { width, height } = t;
    const device = this.scene.device;
    const pitch = rowPitch(width * 16);
    const out = staging(device, pitch * height);
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: t }, { buffer: out, bytesPerRow: pitch }, [width, height]);
    device.queue.submit([encoder.finish()]);
    const raw = new Uint32Array(await mapped(out));
    const data = new Uint32Array(width * height * 4);
    for (let y = 0; y < height; y++) data.set(raw.subarray((y * pitch) / 4, (y * pitch) / 4 + width * 4), y * width * 4);
    return readWaves(data, width, height);
  }
}

