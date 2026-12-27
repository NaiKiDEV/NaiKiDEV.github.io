import { BUFFER, STAGE, TEXTURE, mapped, rowPitch, staging } from "../../shaders/gpu.ts";
import { tryAsync, type Probe } from "../../shaders/probe.ts";
import { DEPTH_FORMAT, renderDescriptor, type Program } from "../../shaders/program.ts";
import type { Region } from "./readback.ts";

export interface Samples {
  readonly count: number;
  readonly samples: Float32Array;
  readonly resolved: Uint8Array;
}

const SAMPLE_COUNT = 4;

export const SAMPLE_AT: readonly (readonly [number, number])[] = [
  [0.375, 0.125],
  [0.875, 0.375],
  [0.125, 0.625],
  [0.625, 0.875],
];

const tools = new WeakMap<Program, Promise<GPURenderPipeline | null>>();
const sampleReaders = new WeakMap<GPUDevice, Promise<{ pipeline: GPUComputePipeline; layout: GPUBindGroupLayout }>>();

async function makeSampleReader(device: GPUDevice): Promise<{ pipeline: GPUComputePipeline; layout: GPUBindGroupLayout }> {
  const layout = device.createBindGroupLayout({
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
  const pipeline = await device.createComputePipelineAsync({ layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }), compute: { module, entryPoint: "read_main" } });
  return { pipeline, layout };
}

function sampleReader(device: GPUDevice): Promise<{ pipeline: GPUComputePipeline; layout: GPUBindGroupLayout }> {
  let reader = sampleReaders.get(device);
  if (!reader) {
    reader = makeSampleReader(device);
    sampleReaders.set(device, reader);
  }
  return reader;
}

function msaaTool(probe: Probe): Promise<GPURenderPipeline | null> {
  let tool = tools.get(probe.program);
  if (!tool) {
    const { device, scene, program } = probe;
    tool = tryAsync(device, () => device.createRenderPipelineAsync({ ...renderDescriptor(scene, program.module, program.scene, program.format), multisample: { count: SAMPLE_COUNT } }));
    tools.set(probe.program, tool);
  }
  return tool;
}

export async function readSamples(probe: Probe, region: Region): Promise<Samples | null> {
  if (!probe.program.render || !probe.mesh) return null;
  const [pipeline, reader] = await Promise.all([msaaTool(probe), sampleReader(probe.device)]);
  if (!pipeline) return null;
  const { device, width, height } = probe;
  const format = probe.program.format;
  const color = device.createTexture({ size: [width, height], format, sampleCount: SAMPLE_COUNT, usage: TEXTURE.RENDER_ATTACHMENT | TEXTURE.TEXTURE_BINDING });
  const depth = device.createTexture({ size: [width, height], format: DEPTH_FORMAT, sampleCount: SAMPLE_COUNT, usage: TEXTURE.RENDER_ATTACHMENT });
  const resolve = probe.texture(format, TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC);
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
  probe.bind(pass);
  pass.setVertexBuffer(0, probe.mesh.buffer);
  pass.draw(probe.mesh.count, probe.program.scene.instances);
  pass.end();
  const read = encoder.beginComputePass();
  read.setPipeline(reader.pipeline);
  read.setBindGroup(0, device.createBindGroup({ layout: reader.layout, entries: [{ binding: 0, resource: color.createView() }, { binding: 1, resource: { buffer: store } }, { binding: 2, resource: { buffer: rect } }] }));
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
