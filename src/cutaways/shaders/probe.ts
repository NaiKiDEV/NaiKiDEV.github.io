import { BUFFER, STAGE, TEXTURE, mapped, rowPitch, staging, type Gpu } from "./gpu.ts";
import { DEPTH_FORMAT, type Program } from "./program.ts";
import { FLOATS_PER_VERTEX, UNIFORM_SIZE, VERTEX_LAYOUT, frameValues, packFrame, type FrameValues, type Groups, type Scene } from "./scene.ts";
import { mirrorModule, rasterProbeModule, type Field, type MirrorPlan } from "./wgsl-shape.ts";

export interface PassTimes {
  readonly compute: number | null;
  readonly render: number | null;
}

export interface Capture {
  readonly width: number;
  readonly height: number;
  readonly color: Uint8Array;
  readonly stencil: Uint8Array;
  readonly gpuMs: PassTimes | null;
}

export interface Fragment {
  readonly triangle: number;
  readonly depth: number;
  readonly front: boolean;
  readonly values: readonly Float32Array[];
}

export interface Raster {
  readonly triangles: number;
  readonly front: Uint32Array;
  readonly back: Uint32Array;
  readonly varyings: readonly Field[];
  readonly hits: readonly Fragment[];
  readonly hitCount: number;
}

export interface VertexRun {
  readonly outputs: MirrorPlan["outputs"];
  readonly ids: readonly number[];
  value(vertex: number, output: number): Float32Array;
}

interface Tools {
  raster: { pipeline: GPURenderPipeline; plan: ReturnType<typeof rasterProbeModule> } | null | undefined;
  shade: GPURenderPipeline | null | undefined;
  mirror: { pipeline: GPUComputePipeline; plan: MirrorPlan } | null | undefined;
}

const HIT_SLOTS = 16;
const tools = new WeakMap<Program, Tools>();
const layouts = new WeakMap<Scene, { raster: GPUBindGroupLayout; mirror: GPUBindGroupLayout }>();

function sceneLayouts(scene: Scene): { raster: GPUBindGroupLayout; mirror: GPUBindGroupLayout } {
  let l = layouts.get(scene);
  if (!l) {
    const device = scene.device;
    l = {
      raster: device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: STAGE.FRAGMENT, buffer: { type: "uniform", hasDynamicOffset: true } },
          { binding: 1, visibility: STAGE.FRAGMENT, buffer: { type: "storage" } },
          { binding: 2, visibility: STAGE.FRAGMENT, buffer: { type: "storage" } },
          { binding: 3, visibility: STAGE.FRAGMENT, buffer: { type: "storage" } },
        ],
      }),
      mirror: device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: STAGE.COMPUTE, buffer: { type: "read-only-storage" } },
          { binding: 1, visibility: STAGE.COMPUTE, buffer: { type: "read-only-storage" } },
          { binding: 2, visibility: STAGE.COMPUTE, buffer: { type: "storage" } },
        ],
      }),
    };
    layouts.set(scene, l);
  }
  return l;
}

async function tryAsync<T>(device: GPUDevice, make: () => Promise<T>): Promise<T | null> {
  device.pushErrorScope("validation");
  try {
    const out = await make();
    const err = await device.popErrorScope();
    return err ? null : out;
  } catch {
    await device.popErrorScope();
    return null;
  }
}

async function compiles(module: GPUShaderModule): Promise<boolean> {
  const info = await module.getCompilationInfo();
  return !info.messages.some((m) => m.type === "error");
}

export function encodeFrame(
  encoder: GPUCommandEncoder,
  program: Program,
  scene: Scene,
  groups: Groups,
  target: GPUTextureView,
  depth: GPUTextureView,
  timing: GPUQuerySet | null,
  base = 0,
  compute = true,
): void {
  const s = program.scene;
  if (compute && program.compute && s.compute) {
    const pass = encoder.beginComputePass(timing ? { timestampWrites: { querySet: timing, beginningOfPassWriteIndex: base, endOfPassWriteIndex: base + 1 } } : {});
    pass.setPipeline(program.compute);
    pass.setBindGroup(0, groups.g0);
    pass.setBindGroup(1, groups.g1);
    pass.dispatchWorkgroups(s.compute.dispatch[0], s.compute.dispatch[1], s.compute.dispatch[2]);
    pass.end();
  }
  const [r, g, b] = s.clear;
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view: target, loadOp: "clear", storeOp: "store", clearValue: { r, g, b, a: 1 } }],
    depthStencilAttachment: { view: depth, depthLoadOp: "clear", depthStoreOp: "store", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "store", stencilClearValue: 0 },
    ...(timing ? { timestampWrites: { querySet: timing, beginningOfPassWriteIndex: base + 2, endOfPassWriteIndex: base + 3 } } : {}),
  });
  if (program.render && scene.mesh) {
    pass.setPipeline(program.render);
    pass.setBindGroup(0, groups.g0);
    pass.setBindGroup(1, groups.empty);
    pass.setBindGroup(2, groups.g2);
    pass.setVertexBuffer(0, scene.mesh.buffer);
    pass.draw(scene.mesh.count, s.instances);
  }
  pass.end();
}

export class Probe {
  readonly gpu: Gpu;
  readonly scene: Scene;
  readonly program: Program;
  readonly time: number;
  readonly width: number;
  readonly height: number;
  readonly pick: readonly [number, number] | null;
  readonly frame: FrameValues;
  readonly mesh: Scene["mesh"];
  private readonly uniform: GPUBuffer;
  private readonly groups: Groups;
  private readonly owned: { destroy(): void }[] = [];

  constructor(gpu: Gpu, scene: Scene, program: Program, time: number, width: number, height: number, pick: readonly [number, number] | null) {
    this.gpu = gpu;
    this.scene = scene;
    this.program = program;
    this.time = time;
    this.width = width;
    this.height = height;
    this.pick = pick;
    this.mesh = scene.mesh;
    this.frame = frameValues(program.scene, time, width, height);
    this.uniform = this.buffer(UNIFORM_SIZE, BUFFER.UNIFORM | BUFFER.COPY_DST);
    gpu.device.queue.writeBuffer(this.uniform, 0, packFrame(this.frame) as Float32Array<ArrayBuffer>);
    this.groups = scene.groups(this.uniform);
  }

  get device(): GPUDevice {
    return this.gpu.device;
  }

  get triangles(): number {
    return Math.floor((this.mesh?.count ?? 0) / 3);
  }

  get vertexData(): Float32Array {
    return this.mesh?.data ?? new Float32Array(0);
  }

  buffer(size: number, usage: number): GPUBuffer {
    const b = this.device.createBuffer({ size: Math.max(16, Math.ceil(size / 16) * 16), usage });
    this.owned.push(b);
    return b;
  }

  texture(format: GPUTextureFormat, usage: number): GPUTexture {
    const t = this.device.createTexture({ size: [this.width, this.height], format, usage });
    this.owned.push(t);
    return t;
  }

  destroy(): void {
    for (const o of this.owned) o.destroy();
    this.owned.length = 0;
  }

  async capture(repeats = 5): Promise<Capture> {
    const compute = !this.scene.stateful;
    const { device } = this;
    const { width, height } = this;
    const color = this.texture(this.program.format, TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC);
    const depth = this.texture(DEPTH_FORMAT, TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC);
    const runs = this.gpu.timestamps ? Math.max(1, repeats) : 1;
    const timing = this.gpu.timestamps ? device.createQuerySet({ type: "timestamp", count: 4 * runs }) : null;
    if (timing) this.owned.push(timing);
    const encoder = device.createCommandEncoder();
    for (let r = 0; r < runs; r++) encodeFrame(encoder, this.program, this.scene, this.groups, color.createView(), depth.createView(), timing, r * 4, compute);
    const colorPitch = rowPitch(width * 4);
    const stencilPitch = rowPitch(width);
    const colorOut = staging(device, colorPitch * height);
    const stencilOut = staging(device, stencilPitch * height);
    encoder.copyTextureToBuffer({ texture: color }, { buffer: colorOut, bytesPerRow: colorPitch }, [width, height]);
    encoder.copyTextureToBuffer({ texture: depth, aspect: "stencil-only" }, { buffer: stencilOut, bytesPerRow: stencilPitch }, [width, height]);
    let timeOut: GPUBuffer | null = null;
    if (timing) {
      const resolved = this.buffer(32 * runs, BUFFER.QUERY_RESOLVE | BUFFER.COPY_SRC);
      timeOut = staging(device, 32 * runs);
      encoder.resolveQuerySet(timing, 0, 4 * runs, resolved, 0);
      encoder.copyBufferToBuffer(resolved, 0, timeOut, 0, 32 * runs);
    }
    device.queue.submit([encoder.finish()]);
    const [c, s, t] = await Promise.all([mapped(colorOut), mapped(stencilOut), timeOut ? mapped(timeOut) : Promise.resolve(null)]);
    const rgba = new Uint8Array(width * height * 4);
    const src = new Uint8Array(c);
    const bgra = this.program.format === "bgra8unorm";
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * colorPitch + x * 4;
        const o = (y * width + x) * 4;
        rgba[o] = src[i + (bgra ? 2 : 0)]!;
        rgba[o + 1] = src[i + 1]!;
        rgba[o + 2] = src[i + (bgra ? 0 : 2)]!;
        rgba[o + 3] = src[i + 3]!;
      }
    }
    const stencil = new Uint8Array(width * height);
    const st = new Uint8Array(s);
    for (let y = 0; y < height; y++) stencil.set(st.subarray(y * stencilPitch, y * stencilPitch + width), y * width);
    let gpuMs: PassTimes | null = null;
    if (t) {
      const q = new BigUint64Array(t);
      const median = (a: number, b: number): number | null => {
        const spans: number[] = [];
        for (let r = 0; r < runs; r++) {
          const s0 = q[r * 4 + a]!;
          const s1 = q[r * 4 + b]!;
          if (s1 >= s0 && s0 > 0n) spans.push(Number(s1 - s0) / 1e6);
        }
        spans.sort((x, y) => x - y);
        return spans.length ? spans[Math.floor(spans.length / 2)]! : null;
      };
      gpuMs = { compute: this.program.compute && compute ? median(0, 1) : null, render: median(2, 3) };
    }
    return { width, height, color: rgba, stencil, gpuMs };
  }

  private tools(): Tools {
    let t = tools.get(this.program);
    if (!t) {
      t = { raster: undefined, shade: undefined, mirror: undefined };
      tools.set(this.program, t);
    }
    return t;
  }

  private async rasterTool(): Promise<Tools["raster"]> {
    const t = this.tools();
    if (t.raster !== undefined) return t.raster;
    const { device, scene, program } = this;
    const layout = device.createPipelineLayout({ bindGroupLayouts: [scene.g0Layout, scene.emptyLayout, scene.g2Layout, sceneLayouts(scene).raster] });
    for (const withVaryings of [true, false]) {
      const plan = rasterProbeModule(program.source.code, withVaryings);
      const module = device.createShaderModule({ code: plan.code });
      if (!(await compiles(module))) continue;
      const pipeline = await tryAsync(device, () =>
        device.createRenderPipelineAsync({
          layout,
          vertex: { module: program.module, buffers: [VERTEX_LAYOUT] },
          fragment: { module, entryPoint: "probe_main", targets: [] },
          primitive: { topology: "triangle-list", cullMode: "none", frontFace: "ccw" },
          depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: "always" },
        }),
      );
      if (pipeline) {
        t.raster = { pipeline, plan };
        return t.raster;
      }
    }
    t.raster = null;
    return null;
  }

  async rasterize(): Promise<Raster | null> {
    if (!this.program.render || !this.mesh) return null;
    const tool = await this.rasterTool();
    if (!tool) return null;
    const { device, scene } = this;
    const n = this.triangles;
    const [px, py] = this.pick ?? [-1, -1];
    const draws = new Uint32Array(Math.max(1, n) * 64);
    for (let i = 0; i < n; i++) {
      draws[i * 64] = i;
      draws[i * 64 + 1] = px >>> 0;
      draws[i * 64 + 2] = py >>> 0;
      draws[i * 64 + 3] = HIT_SLOTS;
    }
    const drawBuf = this.buffer(draws.byteLength, BUFFER.UNIFORM | BUFFER.COPY_DST);
    device.queue.writeBuffer(drawBuf, 0, draws);
    const counts = this.buffer(n * 8, BUFFER.STORAGE | BUFFER.COPY_SRC);
    const hits = this.buffer(16, BUFFER.STORAGE | BUFFER.COPY_SRC);
    const values = this.buffer(HIT_SLOTS * tool.plan.stride * 16, BUFFER.STORAGE | BUFFER.COPY_SRC);
    const g3 = device.createBindGroup({
      layout: sceneLayouts(scene).raster,
      entries: [
        { binding: 0, resource: { buffer: drawBuf, size: 16 } },
        { binding: 1, resource: { buffer: counts } },
        { binding: 2, resource: { buffer: hits } },
        { binding: 3, resource: { buffer: values } },
      ],
    });
    const depth = this.texture(DEPTH_FORMAT, TEXTURE.RENDER_ATTACHMENT);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: { view: depth.createView(), depthLoadOp: "clear", depthStoreOp: "discard", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "discard" },
    });
    pass.setPipeline(tool.pipeline);
    pass.setBindGroup(0, this.groups.g0);
    pass.setBindGroup(1, this.groups.empty);
    pass.setBindGroup(2, this.groups.g2);
    pass.setVertexBuffer(0, this.mesh!.buffer);
    for (let i = 0; i < n; i++) {
      pass.setBindGroup(3, g3, [i * 256]);
      pass.draw(3, this.program.scene.instances, i * 3, 0);
    }
    pass.end();
    const countsOut = staging(device, n * 8);
    const hitsOut = staging(device, 16);
    const valuesOut = staging(device, HIT_SLOTS * tool.plan.stride * 16);
    encoder.copyBufferToBuffer(counts, 0, countsOut, 0, n * 8);
    encoder.copyBufferToBuffer(hits, 0, hitsOut, 0, 16);
    encoder.copyBufferToBuffer(values, 0, valuesOut, 0, HIT_SLOTS * tool.plan.stride * 16);
    device.queue.submit([encoder.finish()]);
    const [c, h, v] = await Promise.all([mapped(countsOut), mapped(hitsOut), mapped(valuesOut)]);
    const all = new Uint32Array(c);
    const front = new Uint32Array(n);
    const back = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      front[i] = all[i * 2]!;
      back[i] = all[i * 2 + 1]!;
    }
    const hitCount = new Uint32Array(h)[0]!;
    const vals = new Float32Array(v);
    const list: Fragment[] = [];
    for (let k = 0; k < Math.min(hitCount, HIT_SLOTS); k++) {
      const base = k * tool.plan.stride * 4;
      const extra: Float32Array[] = [];
      for (let j = 1; j < tool.plan.stride; j++) extra.push(vals.slice(base + j * 4, base + j * 4 + 4));
      list.push({ triangle: vals[base]!, depth: vals[base + 1]!, front: vals[base + 2]! > 0.5, values: extra });
    }
    list.sort((a, b) => a.triangle - b.triangle);
    return { triangles: n, front, back, varyings: tool.plan.varyings, hits: list, hitCount };
  }

  private async shadeTool(): Promise<GPURenderPipeline | null> {
    const t = this.tools();
    if (t.shade !== undefined) return t.shade;
    const { device, scene, program } = this;
    t.shade = await tryAsync(device, () =>
      device.createRenderPipelineAsync({
        layout: scene.renderLayout,
        vertex: { module: program.module, buffers: [VERTEX_LAYOUT] },
        fragment: { module: program.module, targets: [{ format: "rgba32float" }] },
        primitive: { topology: "triangle-list", cullMode: "none", frontFace: "ccw" },
      }),
    );
    return t.shade;
  }

  async shade(triangles: readonly number[]): Promise<Float32Array[] | null> {
    if (!this.pick || !triangles.length || !this.program.render || !this.mesh) return null;
    const pipeline = await this.shadeTool();
    if (!pipeline) return null;
    const { device } = this;
    const [px, py] = this.pick;
    const target = this.texture("rgba32float", TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC);
    const out = staging(device, triangles.length * 256);
    const encoder = device.createCommandEncoder();
    triangles.forEach((tri, k) => {
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, this.groups.g0);
      pass.setBindGroup(1, this.groups.empty);
      pass.setBindGroup(2, this.groups.g2);
      pass.setVertexBuffer(0, this.mesh!.buffer);
      pass.setScissorRect(px, py, 1, 1);
      pass.draw(3, this.program.scene.instances, tri * 3, 0);
      pass.end();
      encoder.copyTextureToBuffer({ texture: target, origin: [px, py] }, { buffer: out, offset: k * 256, bytesPerRow: 256 }, [1, 1]);
    });
    device.queue.submit([encoder.finish()]);
    const data = new Float32Array(await mapped(out));
    return triangles.map((_, k) => data.slice(k * 64, k * 64 + 4));
  }

  private async mirrorTool(): Promise<Tools["mirror"]> {
    const t = this.tools();
    if (t.mirror !== undefined) return t.mirror;
    const { device, scene, program } = this;
    const plan = mirrorModule(program.source.code, FLOATS_PER_VERTEX);
    t.mirror = null;
    if (!plan) return null;
    const module = device.createShaderModule({ code: plan.code });
    if (!(await compiles(module))) return null;
    const layout = device.createPipelineLayout({ bindGroupLayouts: [scene.g0Layout, scene.emptyLayout, scene.g2Layout, sceneLayouts(scene).mirror] });
    const pipeline = await tryAsync(device, () => device.createComputePipelineAsync({ layout, compute: { module, entryPoint: "mirror_main" } }));
    t.mirror = pipeline ? { pipeline, plan } : null;
    return t.mirror;
  }

  async vertices(ids: readonly number[]): Promise<VertexRun | null> {
    if (!ids.length || !this.mesh) return null;
    const tool = await this.mirrorTool();
    if (!tool) return null;
    const { device, scene } = this;
    const slots = tool.plan.outputs.length;
    const idBuf = this.buffer(ids.length * 4, BUFFER.STORAGE | BUFFER.COPY_DST);
    device.queue.writeBuffer(idBuf, 0, new Uint32Array(ids));
    const outBuf = this.buffer(ids.length * slots * 16, BUFFER.STORAGE | BUFFER.COPY_SRC);
    const g3 = device.createBindGroup({
      layout: sceneLayouts(scene).mirror,
      entries: [
        { binding: 0, resource: { buffer: this.mesh!.buffer } },
        { binding: 1, resource: { buffer: idBuf, size: ids.length * 4 } },
        { binding: 2, resource: { buffer: outBuf } },
      ],
    });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(tool.pipeline);
    pass.setBindGroup(0, this.groups.g0);
    pass.setBindGroup(1, this.groups.empty);
    pass.setBindGroup(2, this.groups.g2);
    pass.setBindGroup(3, g3);
    pass.dispatchWorkgroups(Math.ceil(ids.length / 64));
    pass.end();
    const out = staging(device, ids.length * slots * 16);
    encoder.copyBufferToBuffer(outBuf, 0, out, 0, ids.length * slots * 16);
    device.queue.submit([encoder.finish()]);
    const data = new Float32Array(await mapped(out));
    return {
      outputs: tool.plan.outputs,
      ids,
      value(vertex, output) {
        const at = ids.indexOf(vertex);
        if (at < 0) return new Float32Array(4);
        return data.slice((at * slots + output) * 4, (at * slots + output) * 4 + 4);
      },
    };
  }

  async readTexture(texture: GPUTexture, bytesPerPixel: number, rect: { x: number; y: number; width: number; height: number }): Promise<Uint8Array> {
    const pitch = rowPitch(rect.width * bytesPerPixel);
    const out = staging(this.device, pitch * rect.height);
    const encoder = this.device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture, origin: [rect.x, rect.y] }, { buffer: out, bytesPerRow: pitch }, [rect.width, rect.height]);
    this.device.queue.submit([encoder.finish()]);
    const raw = new Uint8Array(await mapped(out));
    const packed = new Uint8Array(rect.width * rect.height * bytesPerPixel);
    for (let y = 0; y < rect.height; y++) packed.set(raw.subarray(y * pitch, y * pitch + rect.width * bytesPerPixel), y * rect.width * bytesPerPixel);
    return packed;
  }

  async readBuffer(buffer: GPUBuffer, size: number, offset = 0): Promise<ArrayBuffer> {
    const out = staging(this.device, size);
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(buffer, offset, out, 0, size);
    this.device.queue.submit([encoder.finish()]);
    return mapped(out);
  }
}
