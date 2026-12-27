import { BUFFER, STAGE, TEXTURE, mapped, staging, type Gpu } from "../../shaders/gpu.ts";
import { compiles, tryAsync, type Probe } from "../../shaders/probe.ts";
import type { Program } from "../../shaders/program.ts";
import { UNIFORM_SIZE, packFrame, type Groups, type Scene } from "../../shaders/scene.ts";
import { EVENT_WORDS, unpackEvents, type TraceEvent } from "../events.ts";
import { probeTraversal, surveyTraversal } from "../shaders.ts";
import { surveyOf, type Survey } from "../survey.ts";

const CAPACITY = 4096;
const HEADER = 4;
const REPEATS = 4;

interface Mirror {
  readonly log: GPUComputePipeline;
  readonly survey: GPUComputePipeline | null;
}

export interface TraceRead {
  readonly events: TraceEvent[];
  readonly corners: readonly TraceEvent[][];
  readonly color: readonly number[];
}

function swap(program: Program, traversal: string): string | null {
  const lines = program.source.code.split("\n");
  let swapped = false;
  const parts = program.source.files.map((f) => {
    if (f.id !== "traversal") return lines.slice(f.start - 1, f.start - 1 + f.lines).join("\n");
    swapped = true;
    return traversal;
  });
  return swapped ? parts.join("\n") : null;
}

export class TraceTool {
  private readonly gpu: Gpu;
  private readonly scene: Scene;
  private readonly layout: GPUBindGroupLayout;
  private readonly mirrors = new Map<string, Mirror | null>();
  private readonly surveys = new Map<string, Promise<Survey | null>>();
  private readonly times = new Map<string, number | null>();

  constructor(gpu: Gpu, scene: Scene) {
    this.gpu = gpu;
    this.scene = scene;
    this.layout = gpu.device.createBindGroupLayout({ entries: [{ binding: 0, visibility: STAGE.COMPUTE, buffer: { type: "storage" } }] });
  }

  private async pipeline(code: string | null): Promise<GPUComputePipeline | null> {
    if (!code) return null;
    const { device, g0Layout, g1Layout, emptyLayout } = this.scene;
    const module = device.createShaderModule({ code });
    if (!(await compiles(module))) return null;
    const layout = device.createPipelineLayout({ bindGroupLayouts: [g0Layout, g1Layout, emptyLayout, this.layout] });
    return tryAsync(device, () => device.createComputePipelineAsync({ layout, compute: { module, entryPoint: "probe_main" } }));
  }

  async prepare(program: Program): Promise<void> {
    const key = program.source.code;
    if (this.mirrors.has(key)) return;
    const log = (await this.pipeline(swap(program, probeTraversal(true)))) ?? (await this.pipeline(swap(program, probeTraversal(false))));
    const survey = log ? await this.pipeline(swap(program, surveyTraversal())) : null;
    this.mirrors.set(key, log ? { log, survey } : null);
  }

  encode(encoder: GPUCommandEncoder, program: Program, groups: Groups): void {
    const c = program.scene.compute;
    if (!c || !program.compute) return;
    const pass = encoder.beginComputePass();
    pass.setPipeline(program.compute);
    pass.setBindGroup(0, groups.g0);
    pass.setBindGroup(1, groups.g1);
    pass.dispatchWorkgroups(c.dispatch[0], c.dispatch[1], c.dispatch[2]);
    pass.end();
  }

  private inputs(probe: Probe, target: GPUTexture): readonly [GPUBindGroup, GPUBindGroup, GPUBindGroup] {
    const { device } = this.scene;
    const uniform = probe.buffer(UNIFORM_SIZE, BUFFER.UNIFORM | BUFFER.COPY_DST);
    device.queue.writeBuffer(uniform, 0, packFrame(probe.frame) as Float32Array<ArrayBuffer>);
    const groups = this.scene.groups(uniform);
    const g1 = device.createBindGroup({
      layout: this.scene.g1Layout,
      entries: [
        { binding: 0, resource: target.createView() },
        { binding: 1, resource: { buffer: this.scene.cells! } },
      ],
    });
    return [groups.g0, g1, groups.empty];
  }

  private target(): GPUTexture {
    const t = this.scene.computeTexture!;
    return this.scene.device.createTexture({ size: [t.width, t.height], format: "rgba8unorm", usage: TEXTURE.STORAGE_BINDING | TEXTURE.COPY_SRC });
  }

  private record(probe: Probe, encoder: GPUCommandEncoder, pipeline: GPUComputePipeline, target: GPUTexture, launch: readonly [number, number], capacity: number): GPUBuffer {
    const { device } = this.scene;
    const size = (HEADER + capacity * EVENT_WORDS) * 4;
    const log = probe.buffer(size, BUFFER.STORAGE | BUFFER.COPY_DST | BUFFER.COPY_SRC);
    device.queue.writeBuffer(log, 0, new Uint32Array([launch[0], launch[1], 0, capacity]));
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    this.inputs(probe, target).forEach((g, i) => pass.setBindGroup(i, g));
    pass.setBindGroup(3, device.createBindGroup({ layout: this.layout, entries: [{ binding: 0, resource: { buffer: log } }] }));
    pass.dispatchWorkgroups(1);
    pass.end();
    const out = staging(device, size);
    encoder.copyBufferToBuffer(log, 0, out, 0, size);
    return out;
  }

  async read(probe: Probe, launch: readonly [number, number]): Promise<TraceRead | null> {
    const mirror = this.mirrors.get(probe.program.source.code);
    if (!mirror || !this.scene.computeTexture) return null;
    const { device } = this.scene;
    const target = this.target();
    const encoder = device.createCommandEncoder();
    const [right, bottom] = [target.width - 1, target.height - 1];
    const own = this.record(probe, encoder, mirror.log, target, launch, CAPACITY);
    const edges = ([[0, 0], [right, 0], [0, bottom], [right, bottom]] as const).map((at) => this.record(probe, encoder, mirror.log, target, at, 2));
    const pixelOut = staging(device, 256);
    encoder.copyTextureToBuffer({ texture: target, origin: [launch[0], launch[1]] }, { buffer: pixelOut, bytesPerRow: 256 }, [1, 1]);
    device.queue.submit([encoder.finish()]);
    const [pixel, raw, ...corners] = await Promise.all([pixelOut, own, ...edges].map((b) => mapped(b)));
    target.destroy();
    const total = new Uint32Array(raw!, 0, HEADER)[2]!;
    const px = new Uint8Array(pixel!);
    return {
      events: unpackEvents(raw!, HEADER, Math.min(total, CAPACITY)),
      corners: corners.map((c) => unpackEvents(c, HEADER, 2)),
      color: [px[0]! / 255, px[1]! / 255, px[2]! / 255],
    };
  }

  survey(probe: Probe): Promise<Survey | null> {
    const key = `${probe.time}\n${probe.program.source.code}`;
    let found = this.surveys.get(key);
    if (!found) {
      found = this.count(probe);
      this.surveys.clear();
      this.surveys.set(key, found);
    }
    return found;
  }

  private async count(probe: Probe): Promise<Survey | null> {
    const pipeline = this.mirrors.get(probe.program.source.code)?.survey;
    const c = probe.program.scene.compute;
    if (!pipeline || !c) return null;
    const { device } = this.scene;
    const target = this.target();
    const size = target.width * target.height * 8;
    const counts = probe.buffer(size, BUFFER.STORAGE | BUFFER.COPY_SRC);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    this.inputs(probe, target).forEach((g, i) => pass.setBindGroup(i, g));
    pass.setBindGroup(3, device.createBindGroup({ layout: this.layout, entries: [{ binding: 0, resource: { buffer: counts } }] }));
    pass.dispatchWorkgroups(c.dispatch[0], c.dispatch[1], c.dispatch[2]);
    pass.end();
    const out = staging(device, size);
    encoder.copyBufferToBuffer(counts, 0, out, 0, size);
    device.queue.submit([encoder.finish()]);
    const raw = await mapped(out);
    const result = surveyOf(raw, [target.width, target.height]);
    target.destroy();
    return result;
  }

  async time(probe: Probe): Promise<number | null> {
    const key = probe.program.source.code;
    const known = this.times.get(key);
    if (known !== undefined) return known;
    const c = probe.program.scene.compute;
    if (!this.gpu.timestamps || !probe.program.compute || !c) return null;
    const { device } = this.scene;
    const target = this.target();
    const querySet = device.createQuerySet({ type: "timestamp", count: 2 });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass({ timestampWrites: { querySet, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } });
    pass.setPipeline(probe.program.compute);
    const [g0, g1] = this.inputs(probe, target);
    pass.setBindGroup(0, g0);
    pass.setBindGroup(1, g1);
    for (let k = 0; k < REPEATS; k++) pass.dispatchWorkgroups(c.dispatch[0], c.dispatch[1], c.dispatch[2]);
    pass.end();
    const resolved = probe.buffer(16, BUFFER.QUERY_RESOLVE | BUFFER.COPY_SRC);
    encoder.resolveQuerySet(querySet, 0, 2, resolved, 0);
    const out = staging(device, 16);
    encoder.copyBufferToBuffer(resolved, 0, out, 0, 16);
    device.queue.submit([encoder.finish()]);
    const q = new BigUint64Array(await mapped(out));
    querySet.destroy();
    target.destroy();
    const ms = Number(q[1]! - q[0]!) / 1e6 / REPEATS;
    const found = ms > 0 ? ms : null;
    this.times.set(key, found);
    return found;
  }
}
