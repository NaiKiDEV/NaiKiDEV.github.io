import type { Gpu } from "../gpu.ts";
import type { PageFrame } from "../page.ts";
import { multiply } from "../matrix.ts";
import { Painter } from "../painter.ts";
import { Pictures } from "../pictures.ts";
import type { ResolvedScene } from "../preset.ts";
import { encodeFrame, tryAsync } from "../probe.ts";
import { depthStencil, renderDescriptor, type Program } from "../program.ts";
import { FLOATS_PER_VERTEX, type Scene } from "../scene.ts";
import { VertexStage, buildStage, type StageTool } from "../vertex-stage.ts";
import { PICTURE_CODE } from "./picture.ts";
import { makeTargets, type Targets } from "./targets.ts";

interface Extras {
  readonly shade: GPURenderPipeline | null;
  readonly stage: StageTool | null;
}

function depthRange(f: PageFrame): readonly [number, number] {
  const data = f.scene.mesh?.data;
  if (!data) return [f.values.near, f.values.far];
  const m = multiply(f.values.viewProj, f.values.model);
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < data.length; i += FLOATS_PER_VERTEX * 3) {
    const w = m[3]! * data[i]! + m[7]! * data[i + 1]! + m[11]! * data[i + 2]! + m[15]!;
    if (w < low) low = w;
    if (w > high) high = w;
  }
  low = Math.max(f.values.near, low);
  return [low, Math.max(low + 0.01, low + (high - low) * 0.85)];
}

export type LivePass = "tags" | "shade" | "frame";

function shadeSettings(s: ResolvedScene): ResolvedScene {
  return { ...s, depth: "always", depthWrite: false, blend: "off" };
}

export class PipelineKit {
  readonly gpu: Gpu;
  readonly scene: Scene;
  readonly pictures: Pictures;
  readonly painter: Painter;
  readonly blankWaves: GPUTextureView;
  stage: VertexStage | null = null;
  full: Targets | null = null;
  live: Targets | null = null;
  depths: readonly [number, number] = [0.1, 20];
  encoded: Program | null = null;
  private readonly extras = new WeakMap<Program, Extras>();
  private readonly building = new WeakSet<Program>();
  private readonly stages = new Map<string, Promise<StageTool | null>>();

  private constructor(gpu: Gpu, scene: Scene, pictures: Pictures, painter: Painter) {
    this.gpu = gpu;
    this.scene = scene;
    this.pictures = pictures;
    this.painter = painter;
    this.blankWaves = gpu.device.createTexture({ size: [1, 1], format: "rgba32uint", usage: 0x4 }).createView();
  }

  static async create(gpu: Gpu, scene: Scene): Promise<PipelineKit> {
    const [pictures, painter] = await Promise.all([Pictures.create(gpu), Painter.create(gpu, PICTURE_CODE)]);
    return new PipelineKit(gpu, scene, pictures, painter);
  }

  has(program: Program): boolean {
    return this.extras.has(program);
  }

  async prepare(program: Program): Promise<void> {
    if (this.extras.has(program) || this.building.has(program)) return;
    this.building.add(program);
    const { device } = this.gpu;
    const source = program.source.code;
    let stage = this.stages.get(source);
    if (!stage) {
      stage = buildStage(this.scene, source);
      this.stages.set(source, stage);
    }
    const settings = shadeSettings(program.scene);
    const shade = program.render
      ? tryAsync(device, () => device.createRenderPipelineAsync({ ...renderDescriptor(this.scene, program.module, settings, program.format), depthStencil: depthStencil(settings) }))
      : Promise.resolve(null);
    const [a, b] = await Promise.all([shade, stage]);
    this.extras.set(program, { shade: a, stage: b });
  }

  encode(f: PageFrame): boolean {
    const extra = this.extras.get(f.program);
    if (!extra) return false;
    this.encoded = f.program;
    const { device, format } = this.gpu;
    if (!this.full || this.full.width !== f.width || this.full.height !== f.height) {
      this.full?.destroy();
      this.live?.destroy();
      this.full = makeTargets(device, format, f.width, f.height);
      this.live = makeTargets(device, format, f.width, f.height);
    }
    if (extra.stage && f.scene.mesh && (!this.stage || !this.stage.fits(f.scene, f.program, extra.stage))) {
      this.stage?.destroy();
      this.stage = new VertexStage(f.scene, f.program, extra.stage);
    }
    if (!extra.stage) {
      this.stage?.destroy();
      this.stage = null;
    }
    encodeFrame(f.encoder, f.program, f.scene, f.groups, this.full.colorView, this.full.passed.view, null, 0, f.advance || !f.scene.stateful);
    if (this.stage) {
      this.stage.encode(f.encoder, f.groups);
      this.pictures.begin(this.stage);
    }
    this.painter.begin();
    this.depths = depthRange(f);
    this.shadePass(f, this.full, f.scene.mesh?.count ?? 0);
    this.tagPass(f, this.full, f.scene.mesh?.count ?? 0);
    return true;
  }

  begin(): void {
    if (this.stage) this.pictures.begin(this.stage);
    this.painter.begin();
  }

  encodeLive(f: PageFrame, passes: readonly LivePass[], triangles: number): void {
    if (!this.live) return;
    const vertices = Math.max(0, Math.floor(triangles)) * 3;
    if (passes.includes("frame")) encodeFrame(f.encoder, f.program, f.scene, f.groups, this.live.colorView, this.live.passed.view, null, 0, false, vertices);
    if (passes.includes("shade")) this.shadePass(f, this.live, vertices);
    if (passes.includes("tags")) this.tagPass(f, this.live, vertices);
  }

  private shadePass(f: PageFrame, to: Targets, vertices: number): void {
    const pipeline = this.extras.get(f.program)?.shade;
    const pass = f.encoder.beginRenderPass({
      colorAttachments: [{ view: to.shadeView, loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
      depthStencilAttachment: { view: to.total.view, depthLoadOp: "clear", depthStoreOp: "store", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "store", stencilClearValue: 0 },
    });
    if (pipeline && f.scene.mesh && vertices > 0) {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, f.groups.g0);
      pass.setBindGroup(1, f.groups.empty);
      pass.setBindGroup(2, f.groups.g2);
      pass.setVertexBuffer(0, f.scene.mesh.buffer);
      pass.draw(vertices, f.program.scene.instances);
    }
    pass.end();
  }

  private tagPass(f: PageFrame, to: Targets, vertices: number): void {
    const pass = f.encoder.beginRenderPass({ colorAttachments: [{ view: to.tagsView, loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
    if (this.stage) this.pictures.tags(pass, { x: 0, y: 0, w: f.width, h: f.height }, f.program.scene.cull, vertices);
    pass.end();
  }

  flush(): void {
    this.pictures.flush();
    this.painter.flush();
  }
}

