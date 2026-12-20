import { BUFFER, STAGE, TEXTURE, mapped, staging } from "../../shaders/gpu";
import type { Probe } from "../../shaders/probe";
import { DEPTH_FORMAT, type Program } from "../../shaders/program";
import { ATTRIBUTES, FLOATS_PER_VERTEX, UNIFORM_SIZE, VERTEX_LAYOUT, packFrame, type Groups, type Scene } from "../../shaders/scene";
import { asVec4, components, vertexShape, type Field } from "../../shaders/wgsl-shape";

export interface Output {
  readonly name: string;
  readonly type: string;
  readonly builtin: string | null;
  readonly size: number;
}

export interface Input {
  readonly name: string;
  readonly size: number;
  readonly location: number | null;
  readonly builtin: string | null;
}

export interface Plan {
  readonly mirror: string;
  readonly pick: string;
  readonly inputs: readonly Input[];
  readonly outputs: readonly Output[];
  readonly position: number;
}

export interface Hit {
  readonly triangle: number;
  readonly instance: number;
  readonly depth: number;
  readonly front: boolean;
}

export interface Picked {
  readonly hits: readonly Hit[];
  readonly front: number;
  readonly back: number;
}

export interface Pair {
  readonly vertex: number;
  readonly instance: number;
}

export interface Mirrored {
  readonly pairs: readonly Pair[];
  readonly slots: number;
  readonly data: Float32Array;
  value(at: number, output: number): Float32Array;
}

const HIT_SLOTS = 16;

function blank(text: string): string {
  return text.replace(/[^\n]/g, " ");
}

function stripIoAttrs(text: string): string {
  return text.replace(/@(location|builtin|interpolate|invariant|blend_src)\b(\s*\([^)]*\))?/g, (m) => blank(m));
}

function size(type: string): number {
  return components(type)?.count ?? 1;
}

function attribute(location: number, type: string, read: (k: number) => string): string | null {
  const a = ATTRIBUTES.find((x) => x.location === location);
  const c = components(type);
  if (!a || !c || c.scalar !== "f32") return null;
  const parts: string[] = [];
  for (let k = 0; k < c.count; k++) parts.push(k < a.size ? read(k) : k === 3 ? "1.0" : "0.0");
  return c.count === 1 ? parts[0]! : `vec${c.count}f(${parts.join(", ")})`;
}

function builtin(name: string | null): string | null {
  if (name === "vertex_index") return "vm_vertex";
  if (name === "instance_index") return "vm_instance";
  return null;
}

export function plan(source: string): Plan | null {
  const shape = vertexShape(source);
  if (!shape) return null;
  const head = source.slice(0, shape.attrAt) + blank("@vertex") + source.slice(shape.attrAt + "@vertex".length, shape.sigStart) + stripIoAttrs(source.slice(shape.sigStart, shape.sigEnd)) + source.slice(shape.sigEnd);
  const inputs: Input[] = [];
  const build = (read: (location: number, k: number) => string): { body: string[]; args: string[] } | null => {
    const body: string[] = [];
    const args: string[] = [];
    const value = (f: Field): string | null => (f.location !== null ? attribute(f.location, f.type, (k) => read(f.location!, k)) : builtin(f.builtin));
    for (const [i, p] of shape.params.entries()) {
      const name = `vm_a${i}`;
      if (p.members) {
        body.push(`  var ${name}: ${p.type};`);
        for (const m of p.members) {
          const v = value(m);
          if (v === null) return null;
          body.push(`  ${name}.${m.name} = ${v};`);
        }
      } else {
        const v = value(p);
        if (v === null) return null;
        body.push(`  let ${name} = ${v};`);
      }
      args.push(name);
    }
    return { body, args };
  };
  for (const p of shape.params) {
    for (const m of p.members ?? [p]) inputs.push({ name: m.name, size: size(m.type), location: m.location, builtin: m.builtin });
  }
  const outputs: Output[] = [];
  const writes: string[] = [];
  let position = -1;
  const members = shape.output.members;
  if (members) {
    for (const m of members) {
      const e = asVec4(`vm_r.${m.name}`, m.type);
      if (!e) return null;
      if (m.builtin === "position") position = outputs.length;
      writes.push(e);
      outputs.push({ name: m.name, type: m.type, builtin: m.builtin, size: size(m.type) });
    }
  } else {
    const e = asVec4("vm_r", shape.output.type);
    if (!e) return null;
    if (shape.output.builtin === "position") position = 0;
    writes.push(e);
    outputs.push({ name: shape.output.builtin ?? "output", type: shape.output.type, builtin: shape.output.builtin, size: size(shape.output.type) });
  }
  if (position < 0) return null;
  const fromBuffer = build((location, k) => {
    const a = ATTRIBUTES.find((x) => x.location === location)!;
    return `vm_data[vm_base + ${a.offset + k}u]`;
  });
  const fromInputs = build((location, k) => `vm_l${location}.${"xyzw"[k]}`);
  if (!fromBuffer || !fromInputs) return null;
  const slots = outputs.length;
  const call = (args: string[]): string => `  let vm_r = ${shape.entry}(${args.join(", ")});`;
  const mirror = [
    head,
    "",
    "@group(3) @binding(0) var<storage, read> vm_data: array<f32>;",
    "@group(3) @binding(1) var<storage, read> vm_pairs: array<vec2u>;",
    "@group(3) @binding(2) var<storage, read_write> vm_out: array<vec4f>;",
    "",
    "@compute @workgroup_size(64)",
    "fn vm_mirror(@builtin(global_invocation_id) vm_gid: vec3u) {",
    "  let vm_i = vm_gid.x;",
    "  if (vm_i >= arrayLength(&vm_pairs)) { return; }",
    "  let vm_vertex = vm_pairs[vm_i].x;",
    "  let vm_instance = vm_pairs[vm_i].y;",
    `  let vm_base = vm_vertex * ${FLOATS_PER_VERTEX}u;`,
    ...fromBuffer.body,
    call(fromBuffer.args),
    ...writes.map((w, k) => `  vm_out[vm_i * ${slots}u + ${k}u] = ${w};`),
    "}",
  ].join("\n");
  const positionExpr = members ? `vm_r.${members.find((m) => m.builtin === "position")!.name}` : "vm_r";
  const declared = ATTRIBUTES.map((a) => `@location(${a.location}) vm_l${a.location}: vec${a.size}f`).join(", ");
  const pick = [
    head,
    "",
    "struct VmPickOut {",
    "  @builtin(position) vm_position: vec4f,",
    "  @location(0) @interpolate(flat) vm_ids: vec2u,",
    "}",
    "",
    "struct VmPick { x: u32, y: u32, slots: u32, pad: u32 }",
    "@group(3) @binding(0) var<uniform> vm_pick: VmPick;",
    "@group(3) @binding(1) var<storage, read_write> vm_counts: array<atomic<u32>, 4>;",
    "@group(3) @binding(2) var<storage, read_write> vm_hits: array<vec4f>;",
    "",
    "@vertex",
    `fn vm_pick_vs(@builtin(vertex_index) vm_vertex: u32, @builtin(instance_index) vm_instance: u32, ${declared}) -> VmPickOut {`,
    ...fromInputs.body,
    call(fromInputs.args),
    "  var vm_o: VmPickOut;",
    `  vm_o.vm_position = ${positionExpr};`,
    "  vm_o.vm_ids = vec2u(vm_vertex / 3u, vm_instance);",
    "  return vm_o;",
    "}",
    "",
    "@fragment",
    "fn vm_pick_fs(vm_in: VmPickOut, @builtin(front_facing) vm_front: bool) {",
    "  atomicAdd(&vm_counts[select(1u, 0u, vm_front)], 1u);",
    "  if (u32(vm_in.vm_position.x) == vm_pick.x && u32(vm_in.vm_position.y) == vm_pick.y) {",
    "    let vm_slot = atomicAdd(&vm_counts[2], 1u);",
    "    if (vm_slot < vm_pick.slots) {",
    "      vm_hits[vm_slot] = vec4f(f32(vm_in.vm_ids.x), f32(vm_in.vm_ids.y), vm_in.vm_position.z, select(0.0, 1.0, vm_front));",
    "    }",
    "  }",
    "}",
  ].join("\n");
  return { mirror, pick, inputs, outputs, position };
}

const POINT = [
  "struct VmPoint { slot: u32, pad0: u32, pad1: u32, pad2: u32 }",
  "@group(3) @binding(0) var<uniform> vm_point: VmPoint;",
  "@group(3) @binding(1) var<storage, read_write> vm_points: array<vec4f>;",
  "",
  "@fragment",
  "fn vm_point_fs(@builtin(position) vm_p: vec4f) {",
  "  vm_points[vm_point.slot] = vec4f(vm_p.xyz, 1.0);",
  "}",
].join("\n");

function copyModule(binding: number): string {
  return [
    `@group(0) @binding(${binding}) var<storage, read> vm_src: array<u32>;`,
    "@group(3) @binding(1) var<storage, read> vm_at: array<u32>;",
    "@group(3) @binding(2) var<storage, read_write> vm_dst: array<u32>;",
    "",
    "@compute @workgroup_size(64)",
    "fn vm_copy(@builtin(global_invocation_id) vm_gid: vec3u) {",
    "  let vm_i = vm_gid.x;",
    "  if (vm_i >= arrayLength(&vm_at)) { return; }",
    "  vm_dst[vm_i] = vm_src[vm_at[vm_i]];",
    "}",
  ].join("\n");
}

interface Layouts {
  readonly mirror: GPUBindGroupLayout;
  readonly pick: GPUBindGroupLayout;
  readonly point: GPUBindGroupLayout;
  readonly copies: Map<number, Promise<GPUComputePipeline | null>>;
}

interface Tools {
  plan: Plan | null;
  mirror: GPUComputePipeline | null | undefined;
  pick: GPURenderPipeline | null | undefined;
  point: GPURenderPipeline | null | undefined;
}

const layouts = new WeakMap<Scene, Layouts>();
const tools = new WeakMap<Program, Tools>();

function sceneLayouts(scene: Scene): Layouts {
  let l = layouts.get(scene);
  if (!l) {
    const d = scene.device;
    l = {
      mirror: d.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: STAGE.COMPUTE, buffer: { type: "read-only-storage" } },
          { binding: 1, visibility: STAGE.COMPUTE, buffer: { type: "read-only-storage" } },
          { binding: 2, visibility: STAGE.COMPUTE, buffer: { type: "storage" } },
        ],
      }),
      pick: d.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: STAGE.FRAGMENT, buffer: { type: "uniform" } },
          { binding: 1, visibility: STAGE.FRAGMENT, buffer: { type: "storage" } },
          { binding: 2, visibility: STAGE.FRAGMENT, buffer: { type: "storage" } },
        ],
      }),
      point: d.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: STAGE.FRAGMENT, buffer: { type: "uniform", hasDynamicOffset: true } },
          { binding: 1, visibility: STAGE.FRAGMENT, buffer: { type: "storage" } },
        ],
      }),
      copies: new Map(),
    };
    layouts.set(scene, l);
  }
  return l;
}

async function attempt<T>(device: GPUDevice, make: () => Promise<T>): Promise<T | null> {
  device.pushErrorScope("validation");
  try {
    const out = await make();
    return (await device.popErrorScope()) ? null : out;
  } catch {
    await device.popErrorScope();
    return null;
  }
}

async function module(device: GPUDevice, code: string): Promise<GPUShaderModule | null> {
  device.pushErrorScope("validation");
  const m = device.createShaderModule({ code });
  const info = await m.getCompilationInfo();
  const err = await device.popErrorScope();
  return err || info.messages.some((x) => x.type === "error") ? null : m;
}

function toolsFor(program: Program): Tools {
  let t = tools.get(program);
  if (!t) {
    t = { plan: plan(program.source.code), mirror: undefined, pick: undefined, point: undefined };
    tools.set(program, t);
  }
  return t;
}

async function mirrorPipeline(probe: Probe): Promise<GPUComputePipeline | null> {
  const t = toolsFor(probe.program);
  if (t.mirror !== undefined) return t.mirror;
  t.mirror = null;
  if (!t.plan) return null;
  const { device, scene } = probe;
  const m = await module(device, t.plan.mirror);
  if (!m) return null;
  const layout = device.createPipelineLayout({ bindGroupLayouts: [scene.g0Layout, scene.emptyLayout, scene.g2Layout, sceneLayouts(scene).mirror] });
  t.mirror = await attempt(device, () => device.createComputePipelineAsync({ layout, compute: { module: m, entryPoint: "vm_mirror" } }));
  return t.mirror;
}

async function pickPipeline(probe: Probe): Promise<GPURenderPipeline | null> {
  const t = toolsFor(probe.program);
  if (t.pick !== undefined) return t.pick;
  t.pick = null;
  if (!t.plan) return null;
  const { device, scene } = probe;
  const m = await module(device, t.plan.pick);
  if (!m) return null;
  const layout = device.createPipelineLayout({ bindGroupLayouts: [scene.g0Layout, scene.emptyLayout, scene.g2Layout, sceneLayouts(scene).pick] });
  t.pick = await attempt(device, () =>
    device.createRenderPipelineAsync({
      layout,
      vertex: { module: m, entryPoint: "vm_pick_vs", buffers: [VERTEX_LAYOUT] },
      fragment: { module: m, entryPoint: "vm_pick_fs", targets: [] },
      primitive: { topology: "triangle-list", cullMode: "none", frontFace: "ccw" },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: "always" },
    }),
  );
  return t.pick;
}

async function pointPipeline(probe: Probe): Promise<GPURenderPipeline | null> {
  const t = toolsFor(probe.program);
  if (t.point !== undefined) return t.point;
  t.point = null;
  const { device, scene, program } = probe;
  if (!program.render) return null;
  const m = await module(device, POINT);
  if (!m) return null;
  const layout = device.createPipelineLayout({ bindGroupLayouts: [scene.g0Layout, scene.emptyLayout, scene.g2Layout, sceneLayouts(scene).point] });
  t.point = await attempt(device, () =>
    device.createRenderPipelineAsync({
      layout,
      vertex: { module: program.module, buffers: [VERTEX_LAYOUT] },
      fragment: { module: m, entryPoint: "vm_point_fs", targets: [] },
      primitive: { topology: "point-list" },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: "always" },
    }),
  );
  return t.point;
}

function copyPipeline(scene: Scene, binding: number): Promise<GPUComputePipeline | null> {
  const l = sceneLayouts(scene);
  let p = l.copies.get(binding);
  if (!p) {
    const device = scene.device;
    p = module(device, copyModule(binding)).then((m) => {
      if (!m) return null;
      const layout = device.createPipelineLayout({ bindGroupLayouts: [scene.g0Layout, scene.emptyLayout, scene.emptyLayout, l.mirror] });
      return attempt(device, () => device.createComputePipelineAsync({ layout, compute: { module: m, entryPoint: "vm_copy" } }));
    });
    l.copies.set(binding, p);
  }
  return p;
}

export async function readWords(probe: Probe, binding: number, words: readonly number[]): Promise<Uint32Array | null> {
  if (!words.length || !probe.scene.dataBuffers.some((d) => d.binding === binding)) return null;
  const pipeline = await copyPipeline(probe.scene, binding);
  if (!pipeline) return null;
  const { device, scene } = probe;
  const uniform = probe.buffer(UNIFORM_SIZE, BUFFER.UNIFORM | BUFFER.COPY_DST);
  const groups = scene.groups(uniform);
  const at = new Uint32Array(words);
  const atBuf = probe.buffer(at.byteLength, BUFFER.STORAGE | BUFFER.COPY_DST);
  device.queue.writeBuffer(atBuf, 0, at);
  const dst = probe.buffer(at.byteLength, BUFFER.STORAGE | BUFFER.COPY_SRC);
  const group = device.createBindGroup({
    layout: sceneLayouts(scene).mirror,
    entries: [
      { binding: 0, resource: { buffer: atBuf, size: at.byteLength } },
      { binding: 1, resource: { buffer: atBuf, size: at.byteLength } },
      { binding: 2, resource: { buffer: dst } },
    ],
  });
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, groups.g0);
  pass.setBindGroup(1, groups.empty);
  pass.setBindGroup(2, groups.empty);
  pass.setBindGroup(3, group);
  pass.dispatchWorkgroups(Math.ceil(at.length / 64));
  pass.end();
  const out = staging(device, at.byteLength);
  encoder.copyBufferToBuffer(dst, 0, out, 0, at.byteLength);
  device.queue.submit([encoder.finish()]);
  return new Uint32Array(await mapped(out));
}

export class Run {
  readonly probe: Probe;
  readonly plan: Plan | null;
  private readonly groups: Groups;
  private encoder: GPUCommandEncoder;
  private reads: { buffer: GPUBuffer; done: (data: ArrayBuffer) => void }[] = [];

  constructor(probe: Probe) {
    this.probe = probe;
    this.plan = toolsFor(probe.program).plan;
    const uniform = probe.buffer(UNIFORM_SIZE, BUFFER.UNIFORM | BUFFER.COPY_DST);
    probe.device.queue.writeBuffer(uniform, 0, packFrame(probe.frame) as Float32Array<ArrayBuffer>);
    this.groups = probe.scene.groups(uniform);
    this.encoder = probe.device.createCommandEncoder();
    const { program, scene } = probe;
    if (program.compute && program.scene.compute && !scene.stateful) {
      const pass = this.encoder.beginComputePass();
      pass.setPipeline(program.compute);
      pass.setBindGroup(0, this.groups.g0);
      pass.setBindGroup(1, this.groups.g1);
      const [x, y, z] = program.scene.compute.dispatch;
      pass.dispatchWorkgroups(x, y, z);
      pass.end();
    }
  }

  private read(source: GPUBuffer, size: number): Promise<ArrayBuffer> {
    const out = staging(this.probe.device, size);
    this.encoder.copyBufferToBuffer(source, 0, out, 0, size);
    return new Promise((resolve) => this.reads.push({ buffer: out, done: resolve }));
  }

  async prepare(): Promise<{ mirror: GPUComputePipeline | null; pick: GPURenderPipeline | null; point: GPURenderPipeline | null }> {
    const [mirror, pick, point] = await Promise.all([mirrorPipeline(this.probe), pickPipeline(this.probe), pointPipeline(this.probe)]);
    return { mirror, pick, point };
  }

  pick(pipeline: GPURenderPipeline): Promise<Picked> | null {
    const { probe } = this;
    const mesh = probe.mesh;
    if (!mesh) return null;
    const [px, py] = probe.pick ?? [0xffffffff, 0xffffffff];
    const uniform = probe.buffer(16, BUFFER.UNIFORM | BUFFER.COPY_DST);
    probe.device.queue.writeBuffer(uniform, 0, new Uint32Array([px, py, HIT_SLOTS, 0]));
    const counts = probe.buffer(16, BUFFER.STORAGE | BUFFER.COPY_SRC);
    const hits = probe.buffer(HIT_SLOTS * 16, BUFFER.STORAGE | BUFFER.COPY_SRC);
    const group = probe.device.createBindGroup({
      layout: sceneLayouts(probe.scene).pick,
      entries: [
        { binding: 0, resource: { buffer: uniform } },
        { binding: 1, resource: { buffer: counts } },
        { binding: 2, resource: { buffer: hits } },
      ],
    });
    const depth = probe.texture(DEPTH_FORMAT, TEXTURE.RENDER_ATTACHMENT);
    const pass = this.encoder.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: { view: depth.createView(), depthLoadOp: "clear", depthStoreOp: "discard", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "discard" },
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, this.groups.g0);
    pass.setBindGroup(1, this.groups.empty);
    pass.setBindGroup(2, this.groups.g2);
    pass.setBindGroup(3, group);
    pass.setVertexBuffer(0, mesh.buffer);
    pass.draw(mesh.count, probe.program.scene.instances);
    pass.end();
    const c = this.read(counts, 16);
    const h = this.read(hits, HIT_SLOTS * 16);
    return Promise.all([c, h]).then(([cb, hb]) => {
      const n = new Uint32Array(cb);
      const v = new Float32Array(hb);
      const list: Hit[] = [];
      for (let k = 0; k < Math.min(n[2]!, HIT_SLOTS); k++) {
        list.push({ triangle: Math.round(v[k * 4]!), instance: Math.round(v[k * 4 + 1]!), depth: v[k * 4 + 2]!, front: v[k * 4 + 3]! > 0.5 });
      }
      list.sort((a, b) => a.instance - b.instance || a.triangle - b.triangle);
      return { hits: list, front: n[0]!, back: n[1]! };
    });
  }

  mirror(pipeline: GPUComputePipeline, pairs: readonly Pair[]): Promise<Mirrored> | null {
    const { probe, plan } = this;
    const mesh = probe.mesh;
    if (!mesh || !plan || !pairs.length) return null;
    const slots = plan.outputs.length;
    const ids = new Uint32Array(pairs.length * 2);
    pairs.forEach((p, i) => {
      ids[i * 2] = p.vertex;
      ids[i * 2 + 1] = p.instance;
    });
    const idBuf = probe.buffer(ids.byteLength, BUFFER.STORAGE | BUFFER.COPY_DST);
    probe.device.queue.writeBuffer(idBuf, 0, ids);
    const size = pairs.length * slots * 16;
    const out = probe.buffer(size, BUFFER.STORAGE | BUFFER.COPY_SRC);
    const group = probe.device.createBindGroup({
      layout: sceneLayouts(probe.scene).mirror,
      entries: [
        { binding: 0, resource: { buffer: mesh.buffer } },
        { binding: 1, resource: { buffer: idBuf, size: ids.byteLength } },
        { binding: 2, resource: { buffer: out } },
      ],
    });
    const pass = this.encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, this.groups.g0);
    pass.setBindGroup(1, this.groups.empty);
    pass.setBindGroup(2, this.groups.g2);
    pass.setBindGroup(3, group);
    pass.dispatchWorkgroups(Math.ceil(pairs.length / 64));
    pass.end();
    return this.read(out, size).then((buf) => {
      const data = new Float32Array(buf);
      return {
        pairs,
        slots,
        data,
        value: (at, output) => data.slice((at * slots + output) * 4, (at * slots + output) * 4 + 4),
      };
    });
  }

  points(pipeline: GPURenderPipeline, pairs: readonly Pair[]): Promise<Float32Array[]> | null {
    const { probe } = this;
    const mesh = probe.mesh;
    if (!mesh || !pairs.length) return null;
    const slots = new Uint32Array(pairs.length * 64);
    pairs.forEach((_, i) => (slots[i * 64] = i));
    const uniform = probe.buffer(slots.byteLength, BUFFER.UNIFORM | BUFFER.COPY_DST);
    probe.device.queue.writeBuffer(uniform, 0, slots);
    const out = probe.buffer(pairs.length * 16, BUFFER.STORAGE | BUFFER.COPY_SRC);
    const group = probe.device.createBindGroup({
      layout: sceneLayouts(probe.scene).point,
      entries: [
        { binding: 0, resource: { buffer: uniform, size: 16 } },
        { binding: 1, resource: { buffer: out } },
      ],
    });
    const depth = probe.texture(DEPTH_FORMAT, TEXTURE.RENDER_ATTACHMENT);
    const pass = this.encoder.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: { view: depth.createView(), depthLoadOp: "clear", depthStoreOp: "discard", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "discard" },
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, this.groups.g0);
    pass.setBindGroup(1, this.groups.empty);
    pass.setBindGroup(2, this.groups.g2);
    pass.setVertexBuffer(0, mesh.buffer);
    pairs.forEach((p, i) => {
      pass.setBindGroup(3, group, [i * 256]);
      pass.draw(1, 1, p.vertex, p.instance);
    });
    pass.end();
    return this.read(out, pairs.length * 16).then((buf) => {
      const data = new Float32Array(buf);
      return pairs.map((_, i) => data.slice(i * 4, i * 4 + 4));
    });
  }

  submit(): void {
    const { device } = this.probe;
    device.queue.submit([this.encoder.finish()]);
    for (const r of this.reads) void mapped(r.buffer).then(r.done);
    this.reads = [];
    this.encoder = device.createCommandEncoder();
  }
}

export function chooseHit(hits: readonly Hit[], cull: GPUCullMode, depth: "less" | "always"): Hit | null {
  const shown = hits.filter((h) => cull === "none" || (cull === "back" ? h.front : !h.front));
  if (!shown.length) return null;
  return depth === "less" ? shown.reduce((a, b) => (b.depth < a.depth ? b : a)) : shown[shown.length - 1]!;
}

interface Copies {
  readonly distinct: number;
  readonly of: (vertex: number) => readonly number[];
}

const copyCache = new WeakMap<Float32Array, Copies>();

export function copies(data: Float32Array): Copies {
  let c = copyCache.get(data);
  if (!c) {
    const count = Math.floor(data.length / FLOATS_PER_VERTEX);
    const first = new Int32Array(count);
    const seen = new Map<string, number>();
    const groups = new Map<number, number[]>();
    for (let v = 0; v < count; v++) {
      const key = Array.from(data.subarray(v * FLOATS_PER_VERTEX, (v + 1) * FLOATS_PER_VERTEX)).join(",");
      const at = seen.get(key);
      if (at === undefined) {
        seen.set(key, v);
        groups.set(v, [v]);
        first[v] = v;
      } else {
        first[v] = at;
        groups.get(at)!.push(v);
      }
    }
    c = { distinct: seen.size, of: (vertex) => groups.get(first[vertex] ?? vertex) ?? [vertex] };
    copyCache.set(data, c);
  }
  return c;
}

export interface Examined {
  readonly plan: Plan | null;
  readonly picked: Picked | null;
  readonly hit: Hit | null;
  readonly corners: readonly Pair[];
  readonly detail: Mirrored | null;
  readonly points: readonly Float32Array[] | null;
  readonly copies: readonly (readonly number[])[];
  readonly same: readonly boolean[];
  readonly all: Mirrored | null;
  readonly distinct: number;
}

function equal(a: Float32Array, b: Float32Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export async function examine(probe: Probe, want: { all: boolean; detail: boolean }): Promise<Examined> {
  const run = new Run(probe);
  const tools = await run.prepare();
  const mesh = probe.mesh;
  const instances = probe.program.scene.instances;
  const count = mesh?.count ?? 0;
  const pickJob = tools.pick && probe.program.render ? run.pick(tools.pick) : null;
  let allJob: Promise<Mirrored> | null = null;
  if (want.all && tools.mirror && count) {
    const pairs: Pair[] = [];
    for (let k = 0; k < instances; k++) for (let v = 0; v < count; v++) pairs.push({ vertex: v, instance: k });
    allJob = run.mirror(tools.mirror, pairs);
  }
  run.submit();
  const [picked, all] = await Promise.all([pickJob, allJob]);
  const scene = probe.program.scene;
  const hit = picked ? chooseHit(picked.hits, scene.cull, scene.depth) : null;
  const corners: Pair[] = hit ? [0, 1, 2].map((k) => ({ vertex: hit.triangle * 3 + k, instance: hit.instance })) : [];
  const c = copies(probe.vertexData);
  const groups = corners.map((p) => c.of(p.vertex));
  let detail: Mirrored | null = null;
  let points: Float32Array[] | null = null;
  if (want.detail && corners.length) {
    const pairs: Pair[] = [...corners];
    const seen = new Set(corners.map((p) => p.vertex));
    for (const g of groups) {
      for (const v of g) {
        if (seen.has(v)) continue;
        seen.add(v);
        pairs.push({ vertex: v, instance: hit!.instance });
      }
    }
    const detailJob = tools.mirror ? run.mirror(tools.mirror, pairs) : null;
    const pointJob = tools.point ? run.points(tools.point, corners) : null;
    run.submit();
    [detail, points] = await Promise.all([detailJob, pointJob]);
  }
  const same = corners.map((p, i) => {
    if (!detail) return false;
    const at = (v: number): number => detail!.pairs.findIndex((q) => q.vertex === v);
    const base = at(p.vertex);
    return groups[i]!.every((v) => {
      const other = at(v);
      for (let o = 0; o < detail!.slots; o++) if (!equal(detail!.value(base, o), detail!.value(other, o))) return false;
      return true;
    });
  });
  return { plan: run.plan, picked, hit, corners, detail, points, copies: groups, same, all, distinct: c.distinct };
}
