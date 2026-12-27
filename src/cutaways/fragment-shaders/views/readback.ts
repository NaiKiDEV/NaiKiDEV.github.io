import { BUFFER, STAGE, TEXTURE, mapped, staging } from "../../shaders/gpu.ts";
import { compiles, tryAsync, type Probe } from "../../shaders/probe.ts";
import { DEPTH_FORMAT, type Program } from "../../shaders/program.ts";
import { VERTEX_LAYOUT } from "../../shaders/scene.ts";
import { asVec4, components, vertexShape, type Field } from "../../shaders/wgsl-shape.ts";

export interface Region {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Slot {
  readonly triangle: number;
  readonly position: Float32Array;
  readonly front: boolean;
  readonly quad: readonly [number, number];
  readonly lod: readonly [number, number] | null;
  readonly values: readonly Float32Array[];
  readonly dx: readonly Float32Array[];
  readonly dy: readonly Float32Array[];
}

export interface Cell {
  readonly total: number;
  readonly front: number;
  readonly slots: readonly Slot[];
}

export interface RegionRead {
  readonly region: Region;
  readonly varyings: readonly Field[];
  readonly levels: number;
  readonly cells: readonly Cell[];
}

const SLOTS = 8;
const MAX_VARYINGS = 4;

interface RegionTool {
  readonly pipeline: GPURenderPipeline;
  readonly varyings: readonly Field[];
  readonly stride: number;
  readonly uv: boolean;
}

const tools = new WeakMap<Program, Promise<RegionTool | null>>();
const regionLayouts = new WeakMap<GPUDevice, GPUBindGroupLayout>();
const levelTextures = new WeakMap<GPUTexture, GPUTexture>();

function regionLayout(device: GPUDevice): GPUBindGroupLayout {
  let layout = regionLayouts.get(device);
  if (!layout) {
    layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE.FRAGMENT, buffer: { type: "uniform", hasDynamicOffset: true } },
        { binding: 1, visibility: STAGE.FRAGMENT, buffer: { type: "storage" } },
        { binding: 2, visibility: STAGE.FRAGMENT, buffer: { type: "storage" } },
        { binding: 3, visibility: STAGE.FRAGMENT, texture: { sampleType: "float" } },
      ],
    });
    regionLayouts.set(device, layout);
  }
  return layout;
}

function half(x: number): number {
  if (x === 0) return 0;
  const e = Math.floor(Math.log2(x));
  const m = Math.round((x / 2 ** e - 1) * 1024);
  return ((e + 15) << 10) | m;
}

function levelTexture(device: GPUDevice, image: GPUTexture): GPUTexture {
  let t = levelTextures.get(image);
  if (!t) {
    t = device.createTexture({ size: [image.width, image.height], mipLevelCount: image.mipLevelCount, format: "rgba16float", usage: TEXTURE.TEXTURE_BINDING | TEXTURE.COPY_DST });
    for (let level = 0; level < image.mipLevelCount; level++) {
      const w = Math.max(1, image.width >> level);
      const h = Math.max(1, image.height >> level);
      const data = new Uint16Array(w * h * 4).fill(half(level));
      device.queue.writeTexture({ texture: t, mipLevel: level }, data, { bytesPerRow: w * 8 }, [w, h]);
    }
    levelTextures.set(image, t);
  }
  return t;
}

function regionCode(source: string, withVaryings: boolean): { code: string; varyings: Field[]; stride: number; uv: boolean } {
  const shape = withVaryings ? vertexShape(source) : null;
  const varyings = (shape?.output.members ?? []).filter((f) => f.location !== null && asVec4("x", f.type) !== null).slice(0, MAX_VARYINGS);
  const uvAt = varyings.findIndex((f) => f.name === "uv" && components(f.type)?.count === 2 && components(f.type)?.scalar === "f32");
  const stride = 3 + varyings.length * 3;
  const lines = [
    "struct RegionIn {",
    "  @builtin(position) region_position: vec4f,",
    "  @builtin(front_facing) region_front: bool,",
    ...varyings.map((f, i) => `  ${f.attrs} region_v${i}: ${f.type},`),
    "}",
    "struct RegionDraw { index: u32, x: u32, y: u32, w: u32, h: u32, slots: u32 }",
    "@group(0) @binding(2) var region_sampler: sampler;",
    "@group(3) @binding(0) var<uniform> region_draw: RegionDraw;",
    "@group(3) @binding(1) var<storage, read_write> region_counts: array<atomic<u32>>;",
    "@group(3) @binding(2) var<storage, read_write> region_values: array<vec4f>;",
    "@group(3) @binding(3) var region_levels: texture_2d<f32>;",
    "@fragment",
    "fn region_main(input: RegionIn) {",
    "  let region_cell = floor(input.region_position.xy * 0.5);",
    "  let region_quad = vec2f(dpdxFine(region_cell.x), dpdyFine(region_cell.y));",
  ];
  varyings.forEach((f, i) => {
    lines.push(`  let region_a${i} = ${asVec4(`input.region_v${i}`, f.type)};`);
    lines.push(`  let region_x${i} = dpdxFine(region_a${i});`);
    lines.push(`  let region_y${i} = dpdyFine(region_a${i});`);
  });
  if (uvAt >= 0) {
    lines.push(
      `  let region_uv = input.region_v${uvAt};`,
      "  let region_size = vec2f(textureDimensions(region_levels));",
      "  let region_rho = max(length(dpdxFine(region_uv) * region_size), length(dpdyFine(region_uv) * region_size));",
      "  let region_lod = vec2f(textureSample(region_levels, region_sampler, region_uv).r, log2(region_rho));",
    );
  } else {
    lines.push("  let region_lod = vec2f(-1.0, -1000.0);");
  }
  lines.push(
    "  let p = vec2u(input.region_position.xy);",
    "  if (p.x >= region_draw.x && p.x < region_draw.x + region_draw.w && p.y >= region_draw.y && p.y < region_draw.y + region_draw.h) {",
    "    let i = (p.y - region_draw.y) * region_draw.w + (p.x - region_draw.x);",
    "    let slot = atomicAdd(&region_counts[i * 2u], 1u);",
    "    atomicAdd(&region_counts[i * 2u + 1u], select(0u, 1u, input.region_front));",
    "    if (slot < region_draw.slots) {",
    `      let base = (i * region_draw.slots + slot) * ${stride}u;`,
    "      region_values[base] = input.region_position;",
    "      region_values[base + 1u] = vec4f(f32(region_draw.index), select(0.0, 1.0, input.region_front), region_quad);",
    "      region_values[base + 2u] = vec4f(region_lod, 0.0, 0.0);",
  );
  varyings.forEach((_, i) => {
    lines.push(`      region_values[base + ${3 + i * 3}u] = region_a${i};`);
    lines.push(`      region_values[base + ${4 + i * 3}u] = region_x${i};`);
    lines.push(`      region_values[base + ${5 + i * 3}u] = region_y${i};`);
  });
  lines.push("    }", "  }", "}");
  return { code: lines.join("\n"), varyings, stride, uv: uvAt >= 0 };
}

function regionTool(probe: Probe): Promise<RegionTool | null> {
  let tool = tools.get(probe.program);
  if (!tool) {
    const { device, scene, program } = probe;
    const layout = device.createPipelineLayout({ bindGroupLayouts: [scene.g0Layout, scene.emptyLayout, scene.g2Layout, regionLayout(device)] });
    tool = (async () => {
      for (const withVaryings of [true, false]) {
        const plan = regionCode(program.source.code, withVaryings);
        const module = device.createShaderModule({ code: plan.code });
        if (!(await compiles(module))) continue;
        const pipeline = await tryAsync(device, () =>
          device.createRenderPipelineAsync({
            layout,
            vertex: { module: program.module, buffers: [VERTEX_LAYOUT] },
            fragment: { module, entryPoint: "region_main", targets: [] },
            primitive: { topology: "triangle-list", cullMode: "none", frontFace: "ccw" },
            depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: "always" },
          }),
        );
        if (pipeline) return { pipeline, varyings: plan.varyings, stride: plan.stride, uv: plan.uv };
      }
      return null;
    })();
    tools.set(probe.program, tool);
  }
  return tool;
}

export interface MeshPart {
  readonly buffer: GPUBuffer;
  readonly count: number;
}

export async function readRegion(probe: Probe, region: Region, mesh: MeshPart | null = probe.mesh): Promise<RegionRead | null> {
  if (!probe.program.render || !mesh) return null;
  const tool = await regionTool(probe);
  if (!tool) return null;
  const { device, scene } = probe;
  const n = Math.floor(mesh.count / 3);
  const pixels = region.w * region.h;
  const draws = new Uint32Array(Math.max(1, n) * 64);
  for (let i = 0; i < n; i++) draws.set([i, region.x, region.y, region.w, region.h, SLOTS], i * 64);
  const drawBuf = probe.buffer(draws.byteLength, BUFFER.UNIFORM | BUFFER.COPY_DST);
  device.queue.writeBuffer(drawBuf, 0, draws);
  const countBytes = pixels * 8;
  const valueBytes = pixels * SLOTS * tool.stride * 16;
  const counts = probe.buffer(countBytes, BUFFER.STORAGE | BUFFER.COPY_SRC);
  const values = probe.buffer(valueBytes, BUFFER.STORAGE | BUFFER.COPY_SRC);
  const g3 = device.createBindGroup({
    layout: regionLayout(device),
    entries: [
      { binding: 0, resource: { buffer: drawBuf, size: 32 } },
      { binding: 1, resource: { buffer: counts } },
      { binding: 2, resource: { buffer: values } },
      { binding: 3, resource: levelTexture(device, scene.image).createView() },
    ],
  });
  const depth = probe.texture(DEPTH_FORMAT, TEXTURE.RENDER_ATTACHMENT);
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({
    colorAttachments: [],
    depthStencilAttachment: { view: depth.createView(), depthLoadOp: "clear", depthStoreOp: "discard", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "discard" },
  });
  pass.setPipeline(tool.pipeline);
  probe.bind(pass);
  pass.setVertexBuffer(0, mesh.buffer);
  for (let i = 0; i < n; i++) {
    pass.setBindGroup(3, g3, [i * 256]);
    pass.draw(3, probe.program.scene.instances, i * 3, 0);
  }
  pass.end();
  const countsOut = staging(device, countBytes);
  const valuesOut = staging(device, valueBytes);
  encoder.copyBufferToBuffer(counts, 0, countsOut, 0, countBytes);
  encoder.copyBufferToBuffer(values, 0, valuesOut, 0, valueBytes);
  device.queue.submit([encoder.finish()]);
  const [c, v] = await Promise.all([mapped(countsOut), mapped(valuesOut)]);
  const cnt = new Uint32Array(c);
  const val = new Float32Array(v);
  const cells: Cell[] = [];
  const vec = (at: number): Float32Array => val.slice(at * 4, at * 4 + 4);
  for (let i = 0; i < pixels; i++) {
    const total = cnt[i * 2]!;
    const slots: Slot[] = [];
    for (let k = 0; k < Math.min(total, SLOTS); k++) {
      const base = (i * SLOTS + k) * tool.stride;
      const position = vec(base);
      const head = vec(base + 1);
      const lod = vec(base + 2);
      const values: Float32Array[] = [];
      const dx: Float32Array[] = [];
      const dy: Float32Array[] = [];
      tool.varyings.forEach((_, j) => {
        values.push(vec(base + 3 + j * 3));
        dx.push(vec(base + 4 + j * 3));
        dy.push(vec(base + 5 + j * 3));
      });
      slots.push({
        triangle: Math.round(head[0]!),
        position,
        front: head[1]! > 0.5,
        quad: [head[2]!, head[3]!],
        lod: tool.uv ? [lod[0]!, lod[1]!] : null,
        values,
        dx,
        dy,
      });
    }
    slots.sort((a, b) => a.triangle - b.triangle);
    cells.push({ total, front: cnt[i * 2 + 1]!, slots });
  }
  return { region, varyings: tool.varyings, levels: scene.image.mipLevelCount, cells };
}
