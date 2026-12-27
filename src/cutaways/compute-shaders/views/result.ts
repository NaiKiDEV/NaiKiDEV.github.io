import { TEXTURE } from "../../shaders/gpu.ts";
import type { PageFrame } from "../../shaders/page.ts";
import { DEPTH_FORMAT } from "../../shaders/program.ts";

export class ResultTarget {
  view: GPUTextureView | null = null;
  size: readonly [number, number] = [0, 0];
  private color: GPUTexture | null = null;
  private depth: GPUTexture | null = null;

  encode(f: PageFrame, launch?: (pass: GPURenderPassEncoder) => void): void {
    const { render, scene } = f.program;
    const mesh = f.scene.mesh;
    if (!render || !mesh) {
      this.view = null;
      return;
    }
    if (!this.color || this.size[0] !== f.width || this.size[1] !== f.height) {
      this.color?.destroy();
      this.depth?.destroy();
      const make = (format: GPUTextureFormat, usage: number): GPUTexture => f.scene.device.createTexture({ size: [f.width, f.height], format, usage });
      this.color = make(f.program.format, TEXTURE.RENDER_ATTACHMENT | TEXTURE.TEXTURE_BINDING);
      this.depth = make(DEPTH_FORMAT, TEXTURE.RENDER_ATTACHMENT);
      this.size = [f.width, f.height];
      this.view = null;
    }
    this.view ??= this.color.createView();
    const [r, g, b] = scene.clear;
    const pass = f.encoder.beginRenderPass({
      colorAttachments: [{ view: this.view, loadOp: "clear", storeOp: "store", clearValue: { r, g, b, a: 1 } }],
      depthStencilAttachment: { view: this.depth!.createView(), depthLoadOp: "clear", depthStoreOp: "discard", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "discard" },
    });
    pass.setPipeline(render);
    pass.setBindGroup(0, f.groups.g0);
    pass.setBindGroup(1, f.groups.empty);
    pass.setBindGroup(2, f.groups.g2);
    pass.setVertexBuffer(0, mesh.buffer);
    if (launch) launch(pass);
    else pass.draw(mesh.count, scene.instances);
    pass.end();
  }
}
