import { TEXTURE, mapped, staging } from "../../shaders/gpu.ts";
import { tryAsync, type Probe } from "../../shaders/probe.ts";
import { DEPTH_FORMAT, stripComments, type Program } from "../../shaders/program.ts";
import { VERTEX_LAYOUT } from "../../shaders/scene.ts";
import { structs } from "../../shaders/wgsl-shape.ts";

export interface Outputs {
  readonly locations: readonly number[];
  readonly depth: boolean;
}

const SENTINEL = -12345;

const tools = new WeakMap<Program, Promise<GPURenderPipeline | null>>();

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

function shadeTool(probe: Probe, locations: readonly number[]): Promise<GPURenderPipeline | null> {
  let tool = tools.get(probe.program);
  if (!tool) {
    const { device, scene, program } = probe;
    const count = Math.max(1, (locations.length ? Math.max(...locations) : 0) + 1);
    const targets: GPUColorTargetState[] = [];
    for (let i = 0; i < count; i++) targets.push({ format: "rgba32float" });
    tool = tryAsync(device, () =>
      device.createRenderPipelineAsync({
        layout: scene.renderLayout,
        vertex: { module: program.module, buffers: [VERTEX_LAYOUT] },
        fragment: { module: program.module, targets },
        primitive: { topology: "triangle-list", cullMode: "none", frontFace: "ccw" },
        depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: "always" },
      }),
    );
    tools.set(probe.program, tool);
  }
  return tool;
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
  const encoder = device.createCommandEncoder();
  triangles.forEach((tri, k) => {
    const pass = encoder.beginRenderPass({
      colorAttachments: targets.map((t) => ({ view: t.createView(), loadOp: "clear" as const, storeOp: "store" as const, clearValue: { r: SENTINEL, g: SENTINEL, b: SENTINEL, a: SENTINEL } })),
      depthStencilAttachment: { view: depth.createView(), depthLoadOp: "clear", depthStoreOp: "discard", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "discard" },
    });
    pass.setPipeline(pipeline);
    probe.bind(pass);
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
