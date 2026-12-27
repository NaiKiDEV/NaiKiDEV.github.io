import { TEXTURE } from "../../shaders/gpu.ts";
import type { PageFrame } from "../../shaders/page.ts";
import type { Targets } from "../../shaders/pipeline/targets.ts";
import { depthPair, type DepthPair } from "../../shaders/pipeline/targets.ts";
import { tryAsync } from "../../shaders/probe.ts";
import { depthStencil, type Program } from "../../shaders/program.ts";
import { VERTEX_LAYOUT, type Scene } from "../../shaders/scene.ts";
import { fragmentOutputs } from "./shade.ts";

const FORMAT: GPUTextureFormat = "rgba8unorm";

export class TargetSet {
  count = 0;
  private readonly scene: Scene;
  private readonly pipelines = new WeakMap<Program, { pipeline: GPURenderPipeline | null; count: number }>();
  private colors: { texture: GPUTexture; view: GPUTextureView }[] = [];
  private depth: DepthPair | null = null;
  private size = "";

  constructor(scene: Scene) {
    this.scene = scene;
  }

  async prepare(program: Program): Promise<void> {
    if (this.pipelines.has(program)) return;
    const { locations } = fragmentOutputs(program.source.code);
    const count = Math.max(1, Math.max(0, ...locations) + 1);
    const { cull } = program.scene;
    const pipeline = await tryAsync(this.scene.device, () =>
      this.scene.device.createRenderPipelineAsync({
        layout: this.scene.renderLayout,
        vertex: { module: program.module, buffers: [VERTEX_LAYOUT] },
        fragment: { module: program.module, targets: Array.from({ length: count }, () => ({ format: FORMAT })) },
        primitive: { topology: "triangle-list", cullMode: cull, frontFace: "ccw" },
        depthStencil: depthStencil(program.scene),
      }),
    );
    this.pipelines.set(program, { pipeline, count });
  }

  encode(f: PageFrame, triangles: number): boolean {
    const made = this.pipelines.get(f.program);
    if (!made?.pipeline || !f.scene.mesh) return false;
    const { device } = this.scene;
    const size = `${f.width}x${f.height}x${made.count}`;
    if (this.size !== size) {
      for (const c of this.colors) c.texture.destroy();
      this.depth?.texture.destroy();
      this.colors = Array.from({ length: made.count }, () => {
        const texture = device.createTexture({ size: [f.width, f.height], format: FORMAT, usage: TEXTURE.RENDER_ATTACHMENT | TEXTURE.TEXTURE_BINDING });
        return { texture, view: texture.createView() };
      });
      this.depth = depthPair(device, f.width, f.height);
      this.size = size;
    }
    this.count = made.count;
    const [r, g, b] = f.program.scene.clear;
    const pass = f.encoder.beginRenderPass({
      colorAttachments: this.colors.map((c) => ({ view: c.view, loadOp: "clear" as const, storeOp: "store" as const, clearValue: { r, g, b, a: 1 } })),
      depthStencilAttachment: { view: this.depth!.view, depthLoadOp: "clear", depthStoreOp: "store", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "store", stencilClearValue: 0 },
    });
    const count = Math.min(f.scene.mesh.count, Math.floor(triangles) * 3);
    pass.setPipeline(made.pipeline);
    pass.setBindGroup(0, f.groups.g0);
    pass.setBindGroup(1, f.groups.empty);
    pass.setBindGroup(2, f.groups.g2);
    pass.setVertexBuffer(0, f.scene.mesh.buffer);
    if (count > 0) pass.draw(count);
    pass.end();
    return true;
  }

  views(target: number, full: Targets, waves: GPUTextureView): GPUTextureView[] | null {
    const color = this.colors[target] ?? this.colors[0];
    if (!color || !this.depth) return null;
    return [color.view, this.depth.depth, this.depth.stencil, full.shadeView, this.depth.stencil, full.tagsView, waves];
  }
}
