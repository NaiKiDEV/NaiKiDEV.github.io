import { BUFFER, STAGE, mapped, staging } from "../../shaders/gpu.ts";
import { compiles, tryAsync } from "../../shaders/probe.ts";
import { locate, type Program } from "../../shaders/program.ts";
import type { Groups, Scene } from "../../shaders/scene.ts";
import { groupOf, indexOf, product, timeline, type Timeline, type V3 } from "../layout.ts";
import { ALL_GROUPS, EVENTS, HEADER, MARKS, MAX_STEPS, RECORD_EVENTS, groupStride, instrument, type Plan } from "./instrument.ts";
import type { SharedVar } from "./workgroup.ts";

const ALL_LIMIT = 4 << 20;

export interface Step {
  readonly line: number;
  readonly base: number;
}

export interface ComputeRead {
  readonly program: Program;
  readonly time: number;
  readonly sel: V3;
  readonly dispatch: V3;
  readonly size: V3;
  readonly plan: Plan | null;
  readonly cells: ArrayBuffer;
  readonly before: ArrayBuffer;
  readonly texels: Uint8Array;
  readonly texture: readonly [number, number];
  readonly rank: Uint32Array | null;
  readonly events: Timeline | null;
  covers(group: V3): boolean;
  ids(sel: V3): Ids | null;
  steps(group: V3): Step[];
  value(v: SharedVar, base: number, i: number): number[];
  writer(slot: number): number | null;
  reads(group: V3): Uint32Array | null;
}

export interface Ids {
  readonly global: V3;
  readonly group: V3;
  readonly local: V3;
  readonly index: number;
}

interface Mirror {
  readonly plan: Plan;
  readonly pipeline: GPUComputePipeline;
}

interface Held {
  readonly program: Program;
  readonly time: number;
  readonly sel: V3;
  readonly size: V3;
  readonly plan: Plan | null;
  readonly all: boolean;
  readonly events: boolean;
}

export interface RunOptions {
  readonly sel: V3;
  readonly events: boolean;
}

const slice3 = (v: readonly number[]): V3 => [v[0]!, v[1]!, v[2]!];

export class ComputeTool {
  readonly scene: Scene;
  rank: GPUBuffer | null = null;
  held: Held | null = null;
  private readonly layout: GPUBindGroupLayout;
  private readonly empty: GPUBindGroup;
  private readonly select: GPUBuffer;
  private readonly mirrors = new Map<string, Mirror | null>();
  private out: GPUBuffer | null = null;
  private marks: GPUBuffer | null = null;
  private before: GPUBuffer | null = null;
  private group: GPUBindGroup | null = null;

  constructor(scene: Scene) {
    const { device } = scene;
    this.scene = scene;
    const storage = { visibility: STAGE.COMPUTE, buffer: { type: "storage" as const } };
    this.layout = device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: STAGE.COMPUTE, buffer: { type: "uniform" } }, { binding: 1, ...storage }, { binding: 2, ...storage }, { binding: 3, ...storage }],
    });
    this.empty = device.createBindGroup({ layout: scene.emptyLayout, entries: [] });
    this.select = device.createBuffer({ size: 32, usage: BUFFER.UNIFORM | BUFFER.COPY_DST });
  }

  async prepare(program: Program): Promise<boolean> {
    const key = program.source.code;
    const known = this.mirrors.get(key);
    if (known !== undefined) return known !== null;
    const plan = instrument(key);
    let made: Mirror | null = null;
    if (plan?.size) {
      const { device } = this.scene;
      const module = device.createShaderModule({ code: plan.code });
      if (await compiles(module)) {
        const layout = device.createPipelineLayout({ bindGroupLayouts: [this.scene.g0Layout, this.scene.g1Layout, this.scene.emptyLayout, this.layout] });
        const pipeline = await tryAsync(device, () => device.createComputePipelineAsync({ layout, compute: { module, entryPoint: program.entries.compute! } }));
        if (pipeline) made = { plan, pipeline };
      }
    }
    this.mirrors.set(key, made);
    return made !== null;
  }

  private room(held: GPUBuffer | null, bytes: number): GPUBuffer {
    if (held && held.size >= bytes) return held;
    held?.destroy();
    this.group = null;
    return this.scene.device.createBuffer({ size: Math.ceil(bytes / 256) * 256, usage: BUFFER.STORAGE | BUFFER.COPY_SRC | BUFFER.COPY_DST });
  }

  private marksSize(plan: Plan, lanes: number, groups: number): number {
    return (MARKS + lanes * (EVENTS + (plan.notes ? groups : 0)) + plan.writers) * 4;
  }

  private bytes(plan: Plan, groups: number, all: boolean): number {
    return (HEADER + (all ? groups : 1) * groupStride(plan.total)) * 16;
  }

  encode(encoder: GPUCommandEncoder, program: Program, groups: Groups, time: number, options: RunOptions): boolean {
    const c = program.scene.compute;
    const cells = this.scene.cells;
    if (!c || !program.compute || !cells) return false;
    const { device } = this.scene;
    const mirror = this.mirrors.get(program.source.code) ?? null;
    const dispatch = slice3(c.dispatch);
    const size: V3 = mirror?.plan.size ?? program.entries.workgroupSize ?? [1, 1, 1];
    this.before = this.room(this.before, cells.size);
    encoder.copyBufferToBuffer(cells, 0, this.before, 0, cells.size);
    const count = product(dispatch);
    const all = Boolean(mirror) && mirror!.plan.total > 0 && this.bytes(mirror!.plan, count, true) <= ALL_LIMIT;
    if (mirror) {
      const { plan } = mirror;
      this.out = this.room(this.out, this.bytes(plan, count, all));
      this.rank = this.room(this.rank, count * 4);
      this.marks = this.room(this.marks, this.marksSize(plan, product(size), count));
      for (const b of [this.out, this.rank, this.marks]) encoder.clearBuffer(b);
      const group = groupOf(options.sel, size);
      device.queue.writeBuffer(this.select, 0, new Uint32Array([...options.sel, 0, ...group, (all ? ALL_GROUPS : 0) | (options.events ? RECORD_EVENTS : 0)]));
      if (!this.group) {
        const buffers = [this.select, this.out, this.rank, this.marks];
        this.group = device.createBindGroup({ layout: this.layout, entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })) });
      }
    }
    const pass = encoder.beginComputePass();
    pass.setPipeline(mirror?.pipeline ?? program.compute);
    pass.setBindGroup(0, groups.g0);
    pass.setBindGroup(1, groups.g1);
    if (mirror) {
      pass.setBindGroup(2, this.empty);
      pass.setBindGroup(3, this.group);
    }
    pass.dispatchWorkgroups(...dispatch);
    pass.end();
    this.held = { program, time, sel: options.sel, size, plan: mirror?.plan ?? null, all, events: options.events };
    return true;
  }

  note(program: Program, time: number, sel: V3): void {
    this.held = { program, time, sel, size: program.entries.workgroupSize ?? [1, 1, 1], plan: null, all: false, events: false };
  }

  advance(encoder: GPUCommandEncoder, program: Program, groups: Groups, time: number): void {
    const c = program.scene.compute;
    const cells = this.scene.cells;
    if (!c || !program.compute || !cells) return;
    this.before = this.room(this.before, cells.size);
    encoder.copyBufferToBuffer(cells, 0, this.before, 0, cells.size);
    const pass = encoder.beginComputePass();
    pass.setPipeline(program.compute);
    pass.setBindGroup(0, groups.g0);
    pass.setBindGroup(1, groups.g1);
    pass.dispatchWorkgroups(...slice3(c.dispatch));
    pass.end();
    if (this.held) this.held = { ...this.held, program, time };
  }

  async read(): Promise<ComputeRead | null> {
    const held = this.held;
    const { device, cells, computeTexture: tex } = this.scene;
    if (!held || !cells || !tex) return null;
    const encoder = device.createCommandEncoder();
    const take = (b: GPUBuffer, bytes: number): GPUBuffer => {
      const out = staging(device, bytes);
      encoder.copyBufferToBuffer(b, 0, out, 0, bytes);
      return out;
    };
    const { plan, size, program, all } = held;
    const dispatch = slice3(program.scene.compute!.dispatch);
    const count = product(dispatch);
    const lanes = product(size);
    const pitch = Math.ceil((tex.width * 4) / 256) * 256;
    const picture = staging(device, pitch * tex.height);
    encoder.copyTextureToBuffer({ texture: tex }, { buffer: picture, bytesPerRow: pitch }, [tex.width, tex.height]);
    const waiting = [take(cells, cells.size), take(this.before ?? cells, cells.size), picture];
    if (plan) waiting.push(take(this.out!, this.bytes(plan, count, all)), take(this.rank!, count * 4), take(this.marks!, this.marksSize(plan, lanes, count)));
    device.queue.submit([encoder.finish()]);
    const [now, before, pixels, out, rank, marks] = await Promise.all(waiting.map((b) => mapped(b)));
    const texels = new Uint8Array(tex.width * tex.height * 4);
    for (let y = 0; y < tex.height; y++) texels.set(new Uint8Array(pixels!, y * pitch, tex.width * 4), y * tex.width * 4);
    const words = out ? new Uint32Array(out) : null;
    const ranks = rank ? new Uint32Array(rank) : null;
    const notes = marks ? new Uint32Array(marks) : null;
    const own = groupOf(held.sel, size);
    const value = (v: SharedVar, at: number): number[] => {
      const view = v.scalar === "f32" ? new Float32Array(out!, at * 16, v.width) : v.scalar === "i32" ? new Int32Array(out!, at * 16, v.width) : new Uint32Array(out!, at * 16, v.width);
      return Array.from(view);
    };
    const covers = (g: V3): boolean => all || (g[0] === own[0] && g[1] === own[1] && g[2] === own[2]);
    return {
      program,
      time: held.time,
      sel: held.sel,
      dispatch,
      size,
      plan,
      cells: now!,
      before: before!,
      texels,
      texture: [tex.width, tex.height],
      rank: ranks,
      events: notes && held.events ? timeline(notes, MARKS, lanes) : null,
      covers,
      ids(sel) {
        if (!words || words[3] !== 1 || sel.some((n, i) => n !== words[i])) return null;
        const three = (at: number): V3 => [words[at]!, words[at + 1]!, words[at + 2]!];
        return { global: three(0), local: three(4), index: words[7]!, group: three(8) };
      },
      steps(g) {
        if (!plan || !words || !plan.total || !covers(g)) return [];
        const first = HEADER + (all ? indexOf(g, dispatch) : 0) * groupStride(plan.total);
        const list: Step[] = [];
        for (let k = 0; k < MAX_STEPS; k++) {
          const at = (first + k) * 4;
          if (words[at + 1] !== k + 1) break;
          list.push({ line: locate(program.source, words[at]!).line, base: first + MAX_STEPS + k * plan.total });
        }
        return list;
      },
      value: (v, base, i) => value(v, base + v.offset + i),
      writer(slot) {
        const by = plan && notes && held.events && slot < plan.writers ? notes[MARKS + lanes * EVENTS + slot]! : 0;
        return by ? by - 1 : null;
      },
      reads(g) {
        if (!plan?.notes || !notes) return null;
        const at = MARKS + lanes * (EVENTS + indexOf(g, dispatch)) + plan.writers;
        const list = notes.slice(at, at + lanes);
        return list.every((n) => n > 0) ? list.map((n) => n - 1) : null;
      },
    };
  }
}
