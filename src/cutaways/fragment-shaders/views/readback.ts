import { BUFFER, STAGE, TEXTURE, mapped, rowPitch, staging } from "../../shaders/gpu";
import type { Probe } from "../../shaders/probe";
import { DEPTH_FORMAT, renderDescriptor, stripComments, type Program } from "../../shaders/program";
import { UNIFORM_SIZE, VERTEX_LAYOUT, packFrame, type Groups } from "../../shaders/scene";
import { asVec4, components, structs, vertexShape, type Field } from "../../shaders/wgsl-shape";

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

export interface Samples {
  readonly count: number;
  readonly samples: Float32Array;
  readonly resolved: Uint8Array;
}

export interface Outputs {
  readonly locations: readonly number[];
  readonly depth: boolean;
}

const SLOTS = 8;
const MAX_VARYINGS = 4;
const SENTINEL = -12345;
const SAMPLE_COUNT = 4;

interface Tools {
  region?: Promise<{ pipeline: GPURenderPipeline; varyings: Field[]; stride: number; uv: boolean } | null>;
  shade?: Promise<GPURenderPipeline | null>;
  msaa?: Promise<GPURenderPipeline | null>;
}

const tools = new WeakMap<Program, Tools>();
const deviceTools = new WeakMap<GPUDevice, { region: GPUBindGroupLayout; read: GPUComputePipeline; readLayout: GPUBindGroupLayout }>();
const levelTextures = new WeakMap<GPUTexture, GPUTexture>();

function toolsFor(program: Program): Tools {
  let t = tools.get(program);
  if (!t) {
    t = {};
    tools.set(program, t);
  }
  return t;
}

function forDevice(device: GPUDevice): { region: GPUBindGroupLayout; read: GPUComputePipeline; readLayout: GPUBindGroupLayout } {
  let d = deviceTools.get(device);
  if (!d) {
    const region = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE.FRAGMENT, buffer: { type: "uniform", hasDynamicOffset: true } },
        { binding: 1, visibility: STAGE.FRAGMENT, buffer: { type: "storage" } },
        { binding: 2, visibility: STAGE.FRAGMENT, buffer: { type: "storage" } },
        { binding: 3, visibility: STAGE.FRAGMENT, texture: { sampleType: "float" } },
      ],
    });
    const readLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE.COMPUTE, texture: { sampleType: "unfilterable-float", multisampled: true } },
        { binding: 1, visibility: STAGE.COMPUTE, buffer: { type: "storage" } },
        { binding: 2, visibility: STAGE.COMPUTE, buffer: { type: "uniform" } },
      ],
    });
    const module = device.createShaderModule({
      code: [
        "struct ReadRect { x: u32, y: u32, w: u32, h: u32 }",
        "@group(0) @binding(0) var read_source: texture_multisampled_2d<f32>;",
        "@group(0) @binding(1) var<storage, read_write> read_out: array<vec4f>;",
        "@group(0) @binding(2) var<uniform> read_rect: ReadRect;",
        "@compute @workgroup_size(8, 8)",
        "fn read_main(@builtin(global_invocation_id) id: vec3u) {",
        "  if (id.x >= read_rect.w || id.y >= read_rect.h) { return; }",
        "  let at = vec2u(read_rect.x + id.x, read_rect.y + id.y);",
        `  for (var s = 0u; s < ${SAMPLE_COUNT}u; s++) {`,
        `    read_out[(id.y * read_rect.w + id.x) * ${SAMPLE_COUNT}u + s] = textureLoad(read_source, at, s);`,
        "  }",
        "}",
      ].join("\n"),
    });
    const read = device.createComputePipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [readLayout] }), compute: { module, entryPoint: "read_main" } });
    d = { region, read, readLayout };
    deviceTools.set(device, d);
  }
  return d;
}

async function guarded<T>(device: GPUDevice, make: () => Promise<T>): Promise<T | null> {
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

export function fragmentOutputs(source: string): Outputs {
  const code = stripComments(source);
  const at = /@fragment\b/.exec(code);
  if (!at) return { locations: [0], depth: false };
  const fn = /\bfn\s+[A-Za-z_][A-Za-z0-9_]*\s*\(/g;
  fn.lastIndex = at.index;
  const m = fn.exec(code);
  if (!m) return { locations: [0], depth: false };
  let depth = 1;
  let i = m.index + m[0].length;
  for (; i < code.length && depth > 0; i++) {
    if (code[i] === "(") depth++;
    if (code[i] === ")") depth--;
  }
  const brace = code.indexOf("{", i);
  const ret = /^\s*->\s*((?:@[A-Za-z_]+(?:\s*\([^)]*\))?\s*)*)([A-Za-z_][A-Za-z0-9_<>]*)/.exec(code.slice(i, brace < 0 ? undefined : brace));
  if (!ret) return { locations: [0], depth: false };
  const direct = /@location\s*\(\s*(\d+)/.exec(ret[1] ?? "");
  if (direct) return { locations: [Number(direct[1])], depth: false };
  if (/@builtin\s*\(\s*frag_depth/.test(ret[1] ?? "")) return { locations: [], depth: true };
  const members = structs(code).get(ret[2]!);
  if (!members) return { locations: [0], depth: false };
  const locations = members.filter((f) => f.location !== null).map((f) => f.location!).sort((a, b) => a - b);
  return { locations, depth: members.some((f) => f.builtin === "frag_depth") };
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

function regionTool(probe: Probe): NonNullable<Tools["region"]> {
  const t = toolsFor(probe.program);
  if (!t.region) {
    const { device, scene, program } = probe;
    const layout = device.createPipelineLayout({ bindGroupLayouts: [scene.g0Layout, scene.emptyLayout, scene.g2Layout, forDevice(device).region] });
    t.region = (async () => {
      for (const withVaryings of [true, false]) {
        const plan = regionCode(program.source.code, withVaryings);
        const module = device.createShaderModule({ code: plan.code });
        const info = await module.getCompilationInfo();
        if (info.messages.some((m) => m.type === "error")) continue;
        const pipeline = await guarded(device, () =>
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
  }
  return t.region;
}

function frameGroups(probe: Probe): Groups {
  const uniform = probe.buffer(UNIFORM_SIZE, BUFFER.UNIFORM | BUFFER.COPY_DST);
  probe.device.queue.writeBuffer(uniform, 0, packFrame(probe.frame) as Float32Array<ArrayBuffer>);
  return probe.scene.groups(uniform);
}

export async function readRegion(probe: Probe, region: Region): Promise<RegionRead | null> {
  if (!probe.program.render || !probe.mesh) return null;
  const tool = await regionTool(probe);
  if (!tool) return null;
  const { device, scene } = probe;
  const n = probe.triangles;
  const pixels = region.w * region.h;
  const draws = new Uint32Array(Math.max(1, n) * 64);
  for (let i = 0; i < n; i++) draws.set([i, region.x, region.y, region.w, region.h, SLOTS], i * 64);
  const drawBuf = probe.buffer(draws.byteLength, BUFFER.UNIFORM | BUFFER.COPY_DST);
  device.queue.writeBuffer(drawBuf, 0, draws);
  const countBytes = pixels * 8;
  const valueBytes = pixels * SLOTS * tool.stride * 16;
  const counts = probe.buffer(countBytes, BUFFER.STORAGE | BUFFER.COPY_SRC);
  const values = probe.buffer(valueBytes, BUFFER.STORAGE | BUFFER.COPY_SRC);
  const groups = frameGroups(probe);
  const g3 = device.createBindGroup({
    layout: forDevice(device).region,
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
  pass.setBindGroup(0, groups.g0);
  pass.setBindGroup(1, groups.empty);
  pass.setBindGroup(2, groups.g2);
  pass.setVertexBuffer(0, probe.mesh.buffer);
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

function shadeTool(probe: Probe, locations: readonly number[]): NonNullable<Tools["shade"]> {
  const t = toolsFor(probe.program);
  if (!t.shade) {
    const { device, scene, program } = probe;
    const count = Math.max(1, (locations.length ? Math.max(...locations) : 0) + 1);
    const targets: GPUColorTargetState[] = [];
    for (let i = 0; i < count; i++) targets.push({ format: "rgba32float" });
    t.shade = guarded(device, () =>
      device.createRenderPipelineAsync({
        layout: scene.renderLayout,
        vertex: { module: program.module, buffers: [VERTEX_LAYOUT] },
        fragment: { module: program.module, targets },
        primitive: { topology: "triangle-list", cullMode: "none", frontFace: "ccw" },
        depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: "always" },
      }),
    );
  }
  return t.shade;
}

export async function shadeAt(probe: Probe, triangles: readonly number[], outputs: Outputs): Promise<(Float32Array | null)[][] | null> {
  if (!probe.pick || !triangles.length || !probe.program.render || !probe.mesh) return null;
  const pipeline = await shadeTool(probe, outputs.locations);
  if (!pipeline) return null;
  const { device } = probe;
  const [px, py] = probe.pick;
  const count = Math.max(1, (outputs.locations.length ? Math.max(...outputs.locations) : 0) + 1);
  const targets: GPUTexture[] = [];
  for (let i = 0; i < count; i++) targets.push(probe.texture("rgba32float", TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC));
  const depth = probe.texture(DEPTH_FORMAT, TEXTURE.RENDER_ATTACHMENT);
  const out = staging(device, triangles.length * count * 256);
  const groups = frameGroups(probe);
  const encoder = device.createCommandEncoder();
  triangles.forEach((tri, k) => {
    const pass = encoder.beginRenderPass({
      colorAttachments: targets.map((t) => ({ view: t.createView(), loadOp: "clear" as const, storeOp: "store" as const, clearValue: { r: SENTINEL, g: SENTINEL, b: SENTINEL, a: SENTINEL } })),
      depthStencilAttachment: { view: depth.createView(), depthLoadOp: "clear", depthStoreOp: "discard", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "discard" },
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, groups.g0);
    pass.setBindGroup(1, groups.empty);
    pass.setBindGroup(2, groups.g2);
    pass.setVertexBuffer(0, probe.mesh!.buffer);
    pass.setScissorRect(px, py, 1, 1);
    pass.draw(3, probe.program.scene.instances, tri * 3, 0);
    pass.end();
    targets.forEach((t, j) => {
      encoder.copyTextureToBuffer({ texture: t, origin: [px, py] }, { buffer: out, offset: (k * count + j) * 256, bytesPerRow: 256 }, [1, 1]);
    });
  });
  device.queue.submit([encoder.finish()]);
  const data = new Float32Array(await mapped(out));
  return triangles.map((_, k) =>
    outputs.locations.map((loc) => {
      const v = data.slice((k * count + loc) * 64, (k * count + loc) * 64 + 4);
      return v[0] === SENTINEL && v[3] === SENTINEL ? null : v;
    }),
  );
}

function msaaTool(probe: Probe): NonNullable<Tools["msaa"]> {
  const t = toolsFor(probe.program);
  if (!t.msaa) {
    const { device, scene, program } = probe;
    t.msaa = guarded(device, () => device.createRenderPipelineAsync({ ...renderDescriptor(scene, program.module, program.scene, program.format), multisample: { count: SAMPLE_COUNT } }));
  }
  return t.msaa;
}

export async function readSamples(probe: Probe, region: Region): Promise<Samples | null> {
  if (!probe.program.render || !probe.mesh) return null;
  const pipeline = await msaaTool(probe);
  if (!pipeline) return null;
  const { device, width, height } = probe;
  const format = probe.program.format;
  const color = device.createTexture({ size: [width, height], format, sampleCount: SAMPLE_COUNT, usage: TEXTURE.RENDER_ATTACHMENT | TEXTURE.TEXTURE_BINDING });
  const depth = device.createTexture({ size: [width, height], format: DEPTH_FORMAT, sampleCount: SAMPLE_COUNT, usage: TEXTURE.RENDER_ATTACHMENT });
  const resolve = probe.texture(format, TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC);
  const groups = frameGroups(probe);
  const tools = forDevice(device);
  const rect = probe.buffer(16, BUFFER.UNIFORM | BUFFER.COPY_DST);
  device.queue.writeBuffer(rect, 0, new Uint32Array([region.x, region.y, region.w, region.h]));
  const sampleBytes = region.w * region.h * SAMPLE_COUNT * 16;
  const store = probe.buffer(sampleBytes, BUFFER.STORAGE | BUFFER.COPY_SRC);
  const [r, g, b] = probe.program.scene.clear;
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view: color.createView(), resolveTarget: resolve.createView(), loadOp: "clear", storeOp: "store", clearValue: { r, g, b, a: 1 } }],
    depthStencilAttachment: { view: depth.createView(), depthLoadOp: "clear", depthStoreOp: "discard", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "discard", stencilClearValue: 0 },
  });
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, groups.g0);
  pass.setBindGroup(1, groups.empty);
  pass.setBindGroup(2, groups.g2);
  pass.setVertexBuffer(0, probe.mesh.buffer);
  pass.draw(probe.mesh.count, probe.program.scene.instances);
  pass.end();
  const read = encoder.beginComputePass();
  read.setPipeline(tools.read);
  read.setBindGroup(0, device.createBindGroup({ layout: tools.readLayout, entries: [{ binding: 0, resource: color.createView() }, { binding: 1, resource: { buffer: store } }, { binding: 2, resource: { buffer: rect } }] }));
  read.dispatchWorkgroups(Math.ceil(region.w / 8), Math.ceil(region.h / 8));
  read.end();
  const pitch = rowPitch(region.w * 4);
  const resolvedOut = staging(device, pitch * region.h);
  const samplesOut = staging(device, sampleBytes);
  encoder.copyTextureToBuffer({ texture: resolve, origin: [region.x, region.y] }, { buffer: resolvedOut, bytesPerRow: pitch }, [region.w, region.h]);
  encoder.copyBufferToBuffer(store, 0, samplesOut, 0, sampleBytes);
  device.queue.submit([encoder.finish()]);
  const [s, rv] = await Promise.all([mapped(samplesOut), mapped(resolvedOut)]);
  color.destroy();
  depth.destroy();
  const raw = new Uint8Array(rv);
  const resolved = new Uint8Array(region.w * region.h * 4);
  const bgra = format === "bgra8unorm";
  for (let y = 0; y < region.h; y++) {
    for (let x = 0; x < region.w; x++) {
      const i = y * pitch + x * 4;
      const o = (y * region.w + x) * 4;
      resolved[o] = raw[i + (bgra ? 2 : 0)]!;
      resolved[o + 1] = raw[i + 1]!;
      resolved[o + 2] = raw[i + (bgra ? 0 : 2)]!;
      resolved[o + 3] = raw[i + 3]!;
    }
  }
  return { count: SAMPLE_COUNT, samples: new Float32Array(s), resolved };
}
