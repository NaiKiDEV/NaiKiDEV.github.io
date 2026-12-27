import { BUFFER, mapped, staging } from "../../shaders/gpu.ts";
import type { Program } from "../../shaders/program.ts";
import type { Groups, Scene } from "../../shaders/scene.ts";

export const PAST = 8;

export async function repeatRuns(scene: Scene, program: Program, groups: Groups, values: number): Promise<number[]> {
  const c = program.scene.compute;
  if (!c || !program.compute || !scene.computeTexture || !scene.cells) return [];
  const { device } = scene;
  const cells = device.createBuffer({ size: scene.cells.size, usage: BUFFER.STORAGE | BUFFER.COPY_SRC | BUFFER.COPY_DST });
  const g1 = device.createBindGroup({
    layout: scene.g1Layout,
    entries: [
      { binding: 0, resource: scene.computeTexture.createView() },
      { binding: 1, resource: { buffer: cells } },
    ],
  });
  const bytes = values * 4;
  const out = staging(device, bytes * PAST);
  const encoder = device.createCommandEncoder();
  for (let r = 0; r < PAST; r++) {
    encoder.clearBuffer(cells);
    const pass = encoder.beginComputePass();
    pass.setPipeline(program.compute);
    pass.setBindGroup(0, groups.g0);
    pass.setBindGroup(1, g1);
    pass.dispatchWorkgroups(c.dispatch[0], c.dispatch[1], c.dispatch[2]);
    pass.end();
    encoder.copyBufferToBuffer(cells, 0, out, r * bytes, bytes);
  }
  device.queue.submit([encoder.finish()]);
  const all = new Uint32Array(await mapped(out));
  cells.destroy();
  return Array.from({ length: PAST }, (_, r) => all.subarray(r * values, (r + 1) * values).reduce((a, b) => a + b, 0));
}
