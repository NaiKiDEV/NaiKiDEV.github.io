import type { Gpu } from "./gpu.ts";
import type { Backing } from "./pictures.ts";
import { DEPTH_FORMAT } from "./program.ts";
import { Sheet, type Box } from "./sheet.ts";

export class Surface {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly sheet: Sheet;
  readonly slots = new Map<string, HTMLElement>();
  readonly boxes = new Map<string, Box>();
  width = 0;
  height = 0;
  dpr = 1;
  backing: Backing = {};
  private context: GPUCanvasContext | null = null;
  private gpu: Gpu | null = null;
  private smooth: { key: string; color: GPUTexture | null; depth: GPUTexture | null } | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    root.classList.add("shd-surface");
    this.canvas = document.createElement("canvas");
    this.canvas.className = "shd-gpu";
    this.sheet = new Sheet("shd-sheet");
    root.append(this.canvas, this.sheet.canvas);
  }

  connect(gpu: Gpu): boolean {
    this.context = this.canvas.getContext("webgpu") as GPUCanvasContext | null;
    if (!this.context) return false;
    this.gpu = gpu;
    this.context.configure({ device: gpu.device, format: gpu.format, alphaMode: "premultiplied" });
    return true;
  }

  get ready(): boolean {
    return this.context !== null && this.width > 0;
  }

  measure(): boolean {
    const r = this.root.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    this.boxes.clear();
    for (const [id, el] of this.slots) {
      const b = el.getBoundingClientRect();
      this.boxes.set(id, { x: b.left - r.left, y: b.top - r.top, w: b.width, h: b.height });
    }
    this.width = r.width;
    this.height = r.height;
    this.dpr = dpr;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.sheet.resize(r.width, r.height, dpr);
    return true;
  }

  box(id: string): Box {
    return this.boxes.get(id) ?? { x: 0, y: 0, w: 0, h: 0 };
  }

  private buffers(): { color: GPUTexture | null; depth: GPUTexture | null } {
    const { width: w, height: h } = this.canvas;
    const sampleCount = this.backing.samples ?? 1;
    const key = `${w}x${h}x${sampleCount}`;
    if (this.smooth?.key !== key) {
      this.smooth?.color?.destroy();
      this.smooth?.depth?.destroy();
      const make = (format: GPUTextureFormat): GPUTexture => this.gpu!.device.createTexture({ size: [w, h], format, sampleCount, usage: 0x10 });
      this.smooth = { key, color: sampleCount > 1 ? make(this.gpu!.format) : null, depth: this.backing.depth ? make(DEPTH_FORMAT) : null };
    }
    return this.smooth;
  }

  pixels(b: Box): Box {
    const d = this.dpr;
    const x = Math.max(0, Math.round(b.x * d));
    const y = Math.max(0, Math.round(b.y * d));
    return { x, y, w: Math.min(this.canvas.width, Math.round((b.x + b.w) * d)) - x, h: Math.min(this.canvas.height, Math.round((b.y + b.h) * d)) - y };
  }

  pass(encoder: GPUCommandEncoder): GPURenderPassEncoder {
    const target = this.context!.getCurrentTexture().createView();
    const { color, depth } = this.buffers();
    return encoder.beginRenderPass({
      colorAttachments: [
        {
          view: color ? color.createView() : target,
          ...(color ? { resolveTarget: target } : {}),
          loadOp: "clear",
          storeOp: color ? "discard" : "store",
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
        },
      ],
      ...(depth ? { depthStencilAttachment: { view: depth.createView(), depthLoadOp: "clear", depthStoreOp: "discard", depthClearValue: 1, stencilLoadOp: "clear", stencilStoreOp: "discard" } } : {}),
    });
  }
}
