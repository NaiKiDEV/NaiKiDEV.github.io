import { BUFFER, STAGE, mapped, staging } from "./gpu.ts";
import { compiles, tryAsync } from "./probe.ts";
import type { Program } from "./program.ts";
import type { Groups, Scene } from "./scene.ts";
import { demoteEntry, entryShape, passThrough } from "./wgsl-shape.ts";

export function orderModule(source: string, size: readonly [number, number, number]): string | null {
  const shape = entryShape(source, "compute");
  if (!shape || shape.params.some((p) => p.members)) return null;
  const { args, signature } = passThrough(shape.params);
  const given = (name: string, type: string): string => {
    const i = shape.params.findIndex((p) => p.builtin === name);
    if (i >= 0) return `wrap_a${i}`;
    signature.push(`@builtin(${name}) order_${name}: ${type}`);
    return `order_${name}`;
  };
  const group = given("workgroup_id", "vec3u");
  const groups = given("num_workgroups", "vec3u");
  const local = given("local_invocation_index", "u32");
  return [
    demoteEntry(source, shape),
    "@group(3) @binding(0) var<storage, read_write> order_next: atomic<u32>;",
    "@group(3) @binding(1) var<storage, read_write> order_of: array<u32>;",
    `@compute @workgroup_size(${size.join(", ")})`,
    `fn order_main(${signature.join(", ")}) {`,
    `  if (${local} == 0u) {`,
    `    let order_at = ${group}.x + ${groups}.x * (${group}.y + ${groups}.y * ${group}.z);`,
    "    order_of[order_at] = atomicAdd(&order_next, 1u) + 1u;",
    "  }",
    `  ${shape.entry}(${args.join(", ")});`,
    "}",
  ].join("\n");
}

export class OrderTool {
  readonly buffer: GPUBuffer;
  readonly capacity = 4096;
  private readonly scene: Scene;
  private readonly next: GPUBuffer;
  private readonly layout: GPUBindGroupLayout;
  private readonly group: GPUBindGroup;
  private readonly empty: GPUBindGroup;
  private readonly pipelines = new Map<string, GPUComputePipeline | null>();

  constructor(scene: Scene) {
    const device = scene.device;
    this.scene = scene;
    this.buffer = device.createBuffer({ size: this.capacity * 4, usage: BUFFER.STORAGE | BUFFER.COPY_SRC | BUFFER.COPY_DST });
    this.next = device.createBuffer({ size: 16, usage: BUFFER.STORAGE | BUFFER.COPY_DST });
    this.layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE.COMPUTE, buffer: { type: "storage" } },
        { binding: 1, visibility: STAGE.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.group = device.createBindGroup({
      layout: this.layout,
      entries: [
        { binding: 0, resource: { buffer: this.next } },
        { binding: 1, resource: { buffer: this.buffer } },
      ],
    });
    this.empty = device.createBindGroup({ layout: scene.emptyLayout, entries: [] });
  }

  async prepare(program: Program): Promise<boolean> {
    const source = program.source.code;
    const known = this.pipelines.get(source);
    if (known !== undefined) return known !== null;
    const size = program.entries.workgroupSize;
    const code = size ? orderModule(source, [size[0], size[1], size[2]]) : null;
    let made: GPUComputePipeline | null = null;
    if (code) {
      const device = this.scene.device;
      const module = device.createShaderModule({ code });
      if (await compiles(module)) {
        const layout = device.createPipelineLayout({ bindGroupLayouts: [this.scene.g0Layout, this.scene.g1Layout, this.scene.emptyLayout, this.layout] });
        made = await tryAsync(device, () => device.createComputePipelineAsync({ layout, compute: { module, entryPoint: "order_main" } }));
      }
    }
    this.pipelines.set(source, made);
    return made !== null;
  }

  encode(encoder: GPUCommandEncoder, program: Program, groups: Groups): boolean {
    const pipeline = this.pipelines.get(program.source.code);
    const c = program.scene.compute;
    if (!pipeline || !c || c.dispatch[0] * c.dispatch[1] * c.dispatch[2] > this.capacity) return false;
    this.scene.device.queue.writeBuffer(this.next, 0, new Uint32Array(4));
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, groups.g0);
    pass.setBindGroup(1, groups.g1);
    pass.setBindGroup(2, this.empty);
    pass.setBindGroup(3, this.group);
    pass.dispatchWorkgroups(c.dispatch[0], c.dispatch[1], c.dispatch[2]);
    pass.end();
    return true;
  }

  async read(count: number): Promise<Uint32Array> {
    const device = this.scene.device;
    const out = staging(device, count * 4);
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.buffer, 0, out, 0, count * 4);
    device.queue.submit([encoder.finish()]);
    return new Uint32Array(await mapped(out));
  }
}
