import { TEXTURE, mapped, rowPitch, staging, type Gpu } from "../../shaders/gpu.ts";
import { Probe } from "../../shaders/probe.ts";
import { DEPTH_FORMAT, buildProgram, type Program } from "../../shaders/program.ts";
import type { Scene } from "../../shaders/scene.ts";

export interface CardCount {
  readonly shaded: number;
  readonly passed: number;
}

export function withoutDepth(code: string): string | null {
  const member = /[ \t]*@builtin\s*\(\s*frag_depth\s*\)\s*(\w+)\s*:\s*f32\s*,?[ \t]*\n?/.exec(code);
  if (!member) return null;
  return code.replace(member[0], "").replace(new RegExp(`[ \\t]*\\b\\w+\\.${member[1]}\\s*=[^;]*;[ \\t]*\\n?`, "g"), "");
}

export interface Times {
  readonly width: number;
  readonly height: number;
  readonly own: number;
  readonly other: number;
}

const TIMED_WIDTH = 480;

export async function timeVariant(gpu: Gpu, scene: Scene, program: Program, probe: Probe): Promise<Times | null> {
  const code = withoutDepth(program.source.code);
  if (!gpu.timestamps || !code) return null;
  const { program: other } = await buildProgram(gpu, scene, { code, files: [] }, program.scene);
  if (!other) return null;
  const width = TIMED_WIDTH;
  const height = Math.round((TIMED_WIDTH * probe.height) / probe.width);
  const time = async (p: Program): Promise<number> => {
    const run = new Probe(gpu, scene, p, probe.time, width, height, null);
    const { gpuMs } = await run.capture(3).finally(() => run.destroy());
    return gpuMs?.render ?? 0;
  };
  const own = await time(program);
  const without = await time(other);
  return own > 0 && without > 0 ? { width, height, own, other: without } : null;
}

export async function countCards(probe: Probe, cards: number): Promise<number[] | null> {
  const { device, program, mesh, width, height } = probe;
  if (!program.render || !mesh) return null;
  const target = probe.texture(program.format, TEXTURE.RENDER_ATTACHMENT);
  const depth = probe.texture(DEPTH_FORMAT, TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC);
  const pitch = rowPitch(width);
  const out = staging(device, pitch * height * cards);
  const encoder = device.createCommandEncoder();
  const each = Math.ceil(probe.triangles / cards) * 3;
  for (let i = 0; i < cards; i++) {
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: target.createView(), loadOp: "clear", storeOp: "discard", clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
      depthStencilAttachment: { view: depth.createView(), depthLoadOp: "clear", depthStoreOp: "store", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "store", stencilClearValue: 0 },
    });
    pass.setPipeline(program.render);
    probe.bind(pass);
    pass.setVertexBuffer(0, mesh.buffer);
    pass.draw(Math.min(mesh.count, (i + 1) * each));
    pass.end();
    encoder.copyTextureToBuffer({ texture: depth, aspect: "stencil-only" }, { buffer: out, offset: i * pitch * height, bytesPerRow: pitch, rowsPerImage: height }, [width, height]);
  }
  device.queue.submit([encoder.finish()]);
  const data = new Uint8Array(await mapped(out));
  let before = 0;
  return Array.from({ length: cards }, (_, i) => {
    let sum = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) sum += data[(i * height + y) * pitch + x]!;
    const own = sum - before;
    before = sum;
    return own;
  });
}
