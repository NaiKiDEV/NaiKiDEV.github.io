import { BUFFER, STAGE, mapped, staging } from "./gpu.ts";
import { compiles, tryAsync } from "./probe.ts";
import type { Program } from "./program.ts";
import { FLOATS_PER_VERTEX, type Groups, type Scene } from "./scene.ts";
import { asVec4, demoteEntry, readAttribute, vertexShape, type Field } from "./wgsl-shape.ts";

export interface StageOutput {
  readonly name: string;
  readonly type: string;
  readonly builtin: string | null;
  readonly location: number | null;
}

export interface StagePlan {
  readonly code: string;
  readonly outputs: readonly StageOutput[];
  readonly position: number;
}

function builtin(name: string | null): string | null {
  if (name === "vertex_index") return "stage_vertex";
  if (name === "instance_index") return "stage_instance";
  return null;
}

export function stageModule(source: string): StagePlan | null {
  const shape = vertexShape(source);
  if (!shape) return null;
  const body: string[] = [];
  const args: string[] = [];
  const read = (f: Field): string | null => (f.location !== null ? readAttribute(f.location, f.type) : builtin(f.builtin));
  for (const [i, p] of shape.params.entries()) {
    const name = `stage_a${i}`;
    if (p.members) {
      body.push(`  var ${name}: ${p.type};`);
      for (const m of p.members) {
        const value = read(m);
        if (value === null) return null;
        body.push(`  ${name}.${m.name} = ${value};`);
      }
    } else {
      const value = read(p);
      if (value === null) return null;
      body.push(`  let ${name} = ${value};`);
    }
    args.push(name);
  }
  const outputs: StageOutput[] = [];
  const writes: string[] = [];
  const members = shape.output.members ?? [{ name: "", type: shape.output.type, builtin: shape.output.builtin, location: null }];
  for (const m of members) {
    const e = asVec4(m.name ? `stage_r.${m.name}` : "stage_r", m.type);
    if (!e) return null;
    writes.push(`  stage_out[stage_i * ${members.length}u + ${outputs.length}u] = ${e};`);
    outputs.push({ name: m.name || (m.builtin ?? "output"), type: m.type, builtin: m.builtin, location: m.location });
  }
  const position = outputs.findIndex((o) => o.builtin === "position");
  if (position < 0) return null;
  const tail = [
    "",
    "@group(3) @binding(0) var<storage, read> mirror_data: array<f32>;",
    "@group(3) @binding(1) var<uniform> stage_count: vec4u;",
    "@group(3) @binding(2) var<storage, read_write> stage_out: array<vec4f>;",
    "",
    "@compute @workgroup_size(64)",
    "fn stage_main(@builtin(global_invocation_id) stage_id: vec3u) {",
    "  let stage_i = stage_id.x;",
    "  if (stage_i >= stage_count.x * stage_count.y) { return; }",
    "  let stage_vertex = stage_i % stage_count.x;",
    "  let stage_instance = stage_i / stage_count.x;",
    `  let mirror_base = stage_vertex * ${FLOATS_PER_VERTEX}u;`,
    ...body,
    `  let stage_r = ${shape.entry}(${args.join(", ")});`,
    ...writes,
    "}",
  ].join("\n");
  return { code: `${demoteEntry(source, shape)}\n${tail}`, outputs, position };
}

export interface StageTool {
  readonly plan: StagePlan;
  readonly pipeline: GPUComputePipeline;
}

const layouts = new WeakMap<Scene, GPUBindGroupLayout>();

function layoutFor(scene: Scene): GPUBindGroupLayout {
  let l = layouts.get(scene);
  if (!l) {
    l = scene.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: STAGE.COMPUTE, buffer: { type: "uniform" } },
        { binding: 2, visibility: STAGE.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    layouts.set(scene, l);
  }
  return l;
}

export async function buildStage(scene: Scene, source: string): Promise<StageTool | null> {
  const plan = stageModule(source);
  if (!plan) return null;
  const device = scene.device;
  const module = device.createShaderModule({ code: plan.code });
  if (!(await compiles(module))) return null;
  const layout = device.createPipelineLayout({ bindGroupLayouts: [scene.g0Layout, scene.emptyLayout, scene.g2Layout, layoutFor(scene)] });
  const pipeline = await tryAsync(device, () => device.createComputePipelineAsync({ layout, compute: { module, entryPoint: "stage_main" } }));
  return pipeline ? { plan, pipeline } : null;
}

export class VertexStage {
  readonly tool: StageTool;
  readonly buffer: GPUBuffer;
  readonly vertices: number;
  readonly instances: number;
  readonly mesh: GPUBuffer;
  private readonly scene: Scene;
  private readonly counts: GPUBuffer;
  private readonly group: GPUBindGroup;

  constructor(scene: Scene, program: Program, tool: StageTool) {
    const device = scene.device;
    this.scene = scene;
    this.tool = tool;
    this.vertices = scene.mesh!.count;
    this.instances = program.scene.instances;
    this.mesh = scene.mesh!.buffer;
    this.buffer = device.createBuffer({ size: this.total * this.slots * 16, usage: BUFFER.STORAGE | BUFFER.COPY_SRC });
    this.counts = device.createBuffer({ size: 16, usage: BUFFER.UNIFORM | BUFFER.COPY_DST });
    device.queue.writeBuffer(this.counts, 0, new Uint32Array([this.vertices, this.instances, 0, 0]));
    this.group = device.createBindGroup({
      layout: layoutFor(scene),
      entries: [
        { binding: 0, resource: { buffer: this.mesh } },
        { binding: 1, resource: { buffer: this.counts } },
        { binding: 2, resource: { buffer: this.buffer } },
      ],
    });
  }

  get total(): number {
    return this.vertices * this.instances;
  }

  get slots(): number {
    return this.tool.plan.outputs.length;
  }

  fits(scene: Scene, program: Program, tool: StageTool): boolean {
    return this.tool === tool && this.mesh === scene.mesh?.buffer && this.instances === program.scene.instances;
  }

  encode(encoder: GPUCommandEncoder, groups: Groups): void {
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.tool.pipeline);
    pass.setBindGroup(0, groups.g0);
    pass.setBindGroup(1, groups.empty);
    pass.setBindGroup(2, groups.g2);
    pass.setBindGroup(3, this.group);
    pass.dispatchWorkgroups(Math.ceil(this.total / 64));
    pass.end();
  }

  async read(ids: readonly number[]): Promise<Float32Array[][]> {
    const device = this.scene.device;
    const size = this.slots * 16;
    const out = staging(device, Math.max(1, ids.length) * size);
    const encoder = device.createCommandEncoder();
    ids.forEach((id, i) => {
      if (id >= 0 && id < this.total) encoder.copyBufferToBuffer(this.buffer, id * size, out, i * size, size);
    });
    device.queue.submit([encoder.finish()]);
    const data = new Float32Array(await mapped(out));
    return ids.map((_, i) => Array.from({ length: this.slots }, (_, s) => data.slice((i * this.slots + s) * 4, (i * this.slots + s) * 4 + 4)));
  }

  async readAll(): Promise<Float32Array> {
    const device = this.scene.device;
    const size = this.total * this.slots * 16;
    const out = staging(device, size);
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.buffer, 0, out, 0, size);
    device.queue.submit([encoder.finish()]);
    return new Float32Array(await mapped(out));
  }

  destroy(): void {
    this.buffer.destroy();
    this.counts.destroy();
  }
}
