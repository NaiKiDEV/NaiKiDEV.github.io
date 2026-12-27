import { TEXTURE } from "./gpu.ts";
import { compiles, tryAsync, type Probe } from "./probe.ts";
import { DEPTH_FORMAT, stripComments, type Program } from "./program.ts";
import { VERTEX_LAYOUT } from "./scene.ts";
import { wrapFragment } from "./wgsl-shape.ts";

export interface SamplePlan {
  readonly code: string;
  readonly texture: string;
}

export function sampleModule(source: string): SamplePlan | null {
  const wrap = wrapFragment(source);
  if (!wrap) return null;
  const found = /\btextureSample\s*\(\s*(\w+)\s*,\s*(\w+)\s*,/.exec(stripComments(wrap.code));
  if (!found) return null;
  const [whole, texture, sampler] = found as unknown as [string, string, string];
  const swapped = wrap.code.slice(0, found.index) + "sample_record(" + wrap.code.slice(found.index + whole.length);
  const code = [
    "var<private> sample_uv: vec2f;",
    swapped,
    "fn sample_record(uv: vec2f) -> vec4f {",
    "  sample_uv = uv;",
    `  return textureSample(${texture}, ${sampler}, uv);`,
    "}",
    "@fragment",
    `fn sample_main(${wrap.signature.join(", ")}) -> @location(0) vec4f {`,
    `  ${wrap.call}`,
    "  return vec4f(sample_uv, 1.0, 1.0);",
    "}",
  ].join("\n");
  return { code, texture };
}

const tools = new WeakMap<Program, { pipeline: GPURenderPipeline; texture: string } | null>();

export async function readSample(probe: Probe): Promise<{ uv: [number, number]; texture: string } | null> {
  const { program, device, scene } = probe;
  if (!probe.pick || !program.render || !probe.mesh) return null;
  let tool = tools.get(program);
  if (tool === undefined) {
    const plan = sampleModule(program.source.code);
    tool = null;
    if (plan) {
      const module = device.createShaderModule({ code: plan.code });
      if (await compiles(module)) {
        const pipeline = await tryAsync(device, () =>
          device.createRenderPipelineAsync({
            layout: scene.renderLayout,
            vertex: { module: program.module, buffers: [VERTEX_LAYOUT] },
            fragment: { module, entryPoint: "sample_main", targets: [{ format: "rgba32float" }] },
            primitive: { topology: "triangle-list", cullMode: program.scene.cull, frontFace: "ccw" },
            depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: program.scene.depthWrite, depthCompare: program.scene.depth },
          }),
        );
        if (pipeline) tool = { pipeline, texture: plan.texture };
      }
    }
    tools.set(program, tool);
  }
  if (!tool) return null;
  const target = probe.texture("rgba32float", TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC);
  const depth = probe.texture(DEPTH_FORMAT, TEXTURE.RENDER_ATTACHMENT);
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({
    colorAttachments: [{ view: target.createView(), loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
    depthStencilAttachment: { view: depth.createView(), depthLoadOp: "clear", depthStoreOp: "discard", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "discard" },
  });
  pass.setPipeline(tool.pipeline);
  probe.bind(pass);
  pass.setVertexBuffer(0, probe.mesh.buffer);
  pass.draw(probe.mesh.count, program.scene.instances);
  pass.end();
  device.queue.submit([encoder.finish()]);
  const bytes = await probe.readTexture(target, 16, { x: probe.pick[0], y: probe.pick[1], width: 1, height: 1 });
  const v = new Float32Array(bytes.buffer, 0, 4);
  return v[3]! > 0 ? { uv: [v[0]!, v[1]!], texture: tool.texture } : null;
}
