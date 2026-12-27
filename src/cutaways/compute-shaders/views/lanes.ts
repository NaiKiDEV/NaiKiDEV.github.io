import { BUFFER, STAGE, TEXTURE, mapped, staging, type Gpu } from "../../shaders/gpu.ts";
import { compiles, tryAsync } from "../../shaders/probe.ts";
import type { Program } from "../../shaders/program.ts";
import { UNIFORM_SIZE, type Scene } from "../../shaders/scene.ts";
import { demoteEntry, entryShape, markBranch, passThrough } from "../../shaders/wgsl-shape.ts";
import { otherBranch, product, subgroupsOf, type Subgroup, type V3 } from "../layout.ts";
import { workgroupSize } from "./workgroup.ts";

export const SIZES = [16, 32, 48, 64, 96] as const;
const RUNS = 5;
const REPEATS = 24;

export interface Branching {
  readonly label: string;
  readonly groups: readonly Subgroup[];
  readonly ms: number | null;
}

export interface Lanes {
  readonly sizes: readonly { readonly size: number; readonly groups: readonly Subgroup[] }[];
  readonly branches: readonly Branching[];
}

const PROBE = `enable subgroups;
override SIZE: u32 = 64u;
@group(0) @binding(0) var<storage, read_write> lanes: array<vec4u>;
@compute @workgroup_size(SIZE)
fn main(
  @builtin(local_invocation_index) index: u32,
  @builtin(subgroup_invocation_id) lane: u32,
  @builtin(subgroup_size) width: u32,
) {
  let first = subgroupMin(index);
  lanes[index] = vec4u(first + 1u, lane, width, 0u);
}`;

export function laneModule(source: string, size: V3): string | null {
  const shape = entryShape(source, "compute");
  if (!shape || shape.params.some((p) => p.members)) return null;
  const marked = markBranch(source, shape, "lane_side");
  const { args, signature } = passThrough(shape.params);
  const given = (name: string, type: string): string => {
    const i = shape.params.findIndex((p) => p.builtin === name);
    if (i >= 0) return `wrap_a${i}`;
    signature.push(`@builtin(${name}) lane_${name}: ${type}`);
    return `lane_${name}`;
  };
  const group = given("workgroup_id", "vec3u");
  const index = given("local_invocation_index", "u32");
  const lane = given("subgroup_invocation_id", "u32");
  const width = given("subgroup_size", "u32");
  return [
    "enable subgroups;",
    "var<private> lane_side: u32 = 0u;",
    demoteEntry(marked, shape),
    "@group(3) @binding(0) var<storage, read_write> lane_out: array<vec4u>;",
    `@compute @workgroup_size(${size.join(", ")})`,
    `fn lane_main(${signature.join(", ")}) {`,
    `  let lane_first = subgroupMin(${index});`,
    `  ${shape.entry}(${args.join(", ")});`,
    `  if (all(${group} == vec3u(0u))) {`,
    `    lane_out[${index}] = vec4u(lane_first + 1u, ${lane}, ${width}, lane_side);`,
    "  }",
    "}",
  ].join("\n");
}

export class LaneTool {
  private readonly gpu: Gpu;
  private readonly scene: Scene;
  private sizes: Promise<Lanes["sizes"]> | null = null;
  private readonly known = new Map<string, Promise<Lanes>>();

  constructor(gpu: Gpu, scene: Scene) {
    this.gpu = gpu;
    this.scene = scene;
  }

  measure(program: Program): Promise<Lanes> {
    const code = program.source.code;
    let found = this.known.get(code);
    if (!found) {
      found = this.run(program);
      this.known.set(code, found);
    }
    return found;
  }

  private async run(program: Program): Promise<Lanes> {
    const code = program.source.code;
    const other = otherBranch(code);
    this.sizes ??= this.measureSizes();
    const sizes = await this.sizes;
    const branches = [await this.branch(code, program, other ? "index / 32" : "this shader")];
    if (other) branches.push(await this.branch(other, program, "index % 2"));
    return { sizes, branches };
  }

  private async measureSizes(): Promise<Lanes["sizes"]> {
    if (!this.gpu.subgroupOps) return [];
    const { device } = this.gpu;
    const module = device.createShaderModule({ code: PROBE });
    if (!(await compiles(module))) return [];
    const layout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: STAGE.COMPUTE, buffer: { type: "storage" } }] });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
    const pipelines = await Promise.all(SIZES.map((SIZE) => tryAsync(device, () => device.createComputePipelineAsync({ layout: pipelineLayout, compute: { module, constants: { SIZE } } }))));
    const encoder = device.createCommandEncoder();
    const reads = pipelines.map((pipeline, i) => {
      if (!pipeline) return null;
      const bytes = SIZES[i]! * 16;
      const buffer = device.createBuffer({ size: bytes, usage: BUFFER.STORAGE | BUFFER.COPY_SRC });
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, device.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer } }] }));
      pass.dispatchWorkgroups(1);
      pass.end();
      const out = staging(device, bytes);
      encoder.copyBufferToBuffer(buffer, 0, out, 0, bytes);
      return { size: SIZES[i]!, out };
    });
    device.queue.submit([encoder.finish()]);
    const all = await Promise.all(reads.map(async (r) => (r ? { size: r.size, groups: subgroupsOf(new Uint32Array(await mapped(r.out)), r.size) } : null)));
    return all.filter((r) => r !== null);
  }

  private async branch(code: string, program: Program, label: string): Promise<Branching> {
    const { device } = this.gpu;
    const size = workgroupSize(code);
    const texture = this.scene.computeTexture!;
    const c = program.scene.compute!;
    const scratch = device.createTexture({ size: [texture.width, texture.height], format: "rgba8unorm", usage: TEXTURE.STORAGE_BINDING });
    const uniform = device.createBuffer({ size: UNIFORM_SIZE, usage: BUFFER.UNIFORM });
    const g1 = device.createBindGroup({
      layout: this.scene.g1Layout,
      entries: [
        { binding: 0, resource: scratch.createView() },
        { binding: 1, resource: { buffer: this.scene.cells! } },
      ],
    });
    const { g0, empty } = this.scene.groups(uniform);
    let groups: Subgroup[] = [];
    const wrapped = this.gpu.subgroupOps && size ? laneModule(code, size) : null;
    if (wrapped && size) {
      const module = device.createShaderModule({ code: wrapped });
      const g3Layout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: STAGE.COMPUTE, buffer: { type: "storage" } }] });
      const layout = device.createPipelineLayout({ bindGroupLayouts: [this.scene.g0Layout, this.scene.g1Layout, this.scene.emptyLayout, g3Layout] });
      const pipeline = (await compiles(module)) ? await tryAsync(device, () => device.createComputePipelineAsync({ layout, compute: { module, entryPoint: "lane_main" } })) : null;
      if (pipeline) {
        const bytes = product(size) * 16;
        const buffer = device.createBuffer({ size: bytes, usage: BUFFER.STORAGE | BUFFER.COPY_SRC });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, g0);
        pass.setBindGroup(1, g1);
        pass.setBindGroup(2, empty);
        pass.setBindGroup(3, device.createBindGroup({ layout: g3Layout, entries: [{ binding: 0, resource: { buffer } }] }));
        pass.dispatchWorkgroups(1);
        pass.end();
        const out = staging(device, bytes);
        encoder.copyBufferToBuffer(buffer, 0, out, 0, bytes);
        device.queue.submit([encoder.finish()]);
        groups = subgroupsOf(new Uint32Array(await mapped(out)), product(size));
        buffer.destroy();
      }
    }
    const ms = await this.time(code, g0, g1, c.dispatch);
    scratch.destroy();
    uniform.destroy();
    return { label, groups, ms };
  }

  private async time(code: string, g0: GPUBindGroup, g1: GPUBindGroup, dispatch: V3): Promise<number | null> {
    if (!this.gpu.timestamps) return null;
    const { device } = this.gpu;
    const module = device.createShaderModule({ code });
    const entry = entryShape(code, "compute")?.entry;
    if (!entry || !(await compiles(module))) return null;
    const pipeline = await tryAsync(device, () => device.createComputePipelineAsync({ layout: this.scene.computeLayout, compute: { module, entryPoint: entry } }));
    if (!pipeline) return null;
    const querySet = device.createQuerySet({ type: "timestamp", count: RUNS * 2 });
    const encoder = device.createCommandEncoder();
    for (let r = 0; r < RUNS; r++) {
      const pass = encoder.beginComputePass({ timestampWrites: { querySet, beginningOfPassWriteIndex: r * 2, endOfPassWriteIndex: r * 2 + 1 } });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, g0);
      pass.setBindGroup(1, g1);
      for (let k = 0; k < REPEATS; k++) pass.dispatchWorkgroups(...dispatch);
      pass.end();
    }
    const resolved = device.createBuffer({ size: RUNS * 16, usage: BUFFER.QUERY_RESOLVE | BUFFER.COPY_SRC });
    encoder.resolveQuerySet(querySet, 0, RUNS * 2, resolved, 0);
    const out = staging(device, RUNS * 16);
    encoder.copyBufferToBuffer(resolved, 0, out, 0, RUNS * 16);
    device.queue.submit([encoder.finish()]);
    const q = new BigUint64Array(await mapped(out));
    querySet.destroy();
    resolved.destroy();
    const spans = Array.from({ length: RUNS }, (_, r) => Number(q[r * 2 + 1]! - q[r * 2]!) / 1e6 / REPEATS).filter((v) => v > 0).sort((a, b) => a - b);
    return spans[Math.floor(spans.length / 2)] ?? null;
  }
}
