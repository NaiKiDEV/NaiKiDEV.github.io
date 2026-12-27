import { BUFFER, mapped, staging } from "../../shaders/gpu.ts";
import { compiles, tryAsync } from "../../shaders/probe.ts";
import { stripComments, type Program } from "../../shaders/program.ts";
import type { Groups, Scene } from "../../shaders/scene.ts";

export const OBJECTS = 1024;
const ARGS = 32;

export interface IndirectRead {
  readonly groups: readonly [number, number, number];
  readonly visible: number;
  readonly draw: readonly [number, number, number, number];
  readonly list: Uint32Array;
  readonly lit: ReadonlySet<number>;
}

export function computeEntries(code: string): string[] {
  return [...stripComments(code).matchAll(/@compute\b[\s\S]*?\bfn\s+([A-Za-z_]\w*)/g)].map((m) => m[1]!);
}

export class IndirectTool {
  private readonly scene: Scene;
  private readonly args: GPUBuffer;
  private readonly known = new Map<string, readonly GPUComputePipeline[] | null>();

  constructor(scene: Scene) {
    this.scene = scene;
    this.args = scene.device.createBuffer({ size: ARGS, usage: BUFFER.INDIRECT | BUFFER.COPY_DST | BUFFER.COPY_SRC });
  }

  async prepare(program: Program): Promise<boolean> {
    const code = program.source.code;
    const found = this.known.get(code);
    if (found !== undefined) return found !== null;
    const entries = computeEntries(code);
    let made: readonly GPUComputePipeline[] | null = null;
    if (entries.length === 3 && (await compiles(program.module))) {
      const { device, computeLayout: layout } = this.scene;
      const all = await Promise.all(entries.map((entryPoint) => tryAsync(device, () => device.createComputePipelineAsync({ layout, compute: { module: program.module, entryPoint } }))));
      if (all.every((p) => p !== null)) made = all as GPUComputePipeline[];
    }
    this.known.set(code, made);
    return made !== null;
  }

  encode(encoder: GPUCommandEncoder, program: Program, groups: Groups): boolean {
    const pipelines = this.known.get(program.source.code);
    const c = program.scene.compute;
    const cells = this.scene.cells;
    if (!pipelines || !c || !cells) return false;
    encoder.clearBuffer(cells, 0, ARGS);
    const run = (i: number, launch: (pass: GPUComputePassEncoder) => void): void => {
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipelines[i]!);
      pass.setBindGroup(0, groups.g0);
      pass.setBindGroup(1, groups.g1);
      launch(pass);
      pass.end();
    };
    run(0, (pass) => pass.dispatchWorkgroups(c.dispatch[0], c.dispatch[1], c.dispatch[2]));
    run(1, (pass) => pass.dispatchWorkgroups(1));
    encoder.copyBufferToBuffer(cells, 0, this.args, 0, ARGS);
    run(2, (pass) => pass.dispatchWorkgroupsIndirect(this.args, 0));
    return true;
  }

  draw(pass: GPURenderPassEncoder): void {
    pass.drawIndirect(this.args, 16);
  }

  async read(): Promise<IndirectRead | null> {
    const cells = this.scene.cells;
    if (!cells) return null;
    const { device } = this.scene;
    const bytes = ARGS + OBJECTS * 4;
    const out = staging(device, bytes);
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(cells, 0, out, 0, bytes);
    device.queue.submit([encoder.finish()]);
    const u = new Uint32Array(await mapped(out));
    const visible = Math.min(OBJECTS, u[3]!);
    const list = u.slice(8, 8 + visible);
    return { groups: [u[0]!, u[1]!, u[2]!], visible, draw: [u[4]!, u[5]!, u[6]!, u[7]!], list, lit: new Set(list) };
  }
}

export function placeObject(i: number): readonly [number, number] {
  const random = (seed: number): number => {
    let x = (Math.imul(seed, 747796405) + 2891336453) >>> 0;
    const shift = (x >>> 28) + 4;
    x = Math.imul((x >>> shift) ^ x, 277803737) >>> 0;
    return (((x >>> 22) ^ x) >>> 0) / 4294967296;
  };
  return [(i % 32) - 16 + 0.2 + 0.6 * random(i * 2), Math.floor(i / 32) - 16 + 0.2 + 0.6 * random(i * 2 + 1)];
}
