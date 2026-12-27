import { TEXTURE } from "../gpu.ts";
import { DEPTH_FORMAT } from "../program.ts";

export interface DepthPair {
  readonly texture: GPUTexture;
  readonly view: GPUTextureView;
  readonly depth: GPUTextureView;
  readonly stencil: GPUTextureView;
}

export interface Targets {
  readonly width: number;
  readonly height: number;
  readonly color: GPUTexture;
  readonly colorView: GPUTextureView;
  readonly shade: GPUTexture;
  readonly shadeView: GPUTextureView;
  readonly tags: GPUTexture;
  readonly tagsView: GPUTextureView;
  readonly passed: DepthPair;
  readonly total: DepthPair;
  destroy(): void;
}

export function depthPair(device: GPUDevice, width: number, height: number): DepthPair {
  const texture = device.createTexture({ size: [width, height], format: DEPTH_FORMAT, usage: TEXTURE.RENDER_ATTACHMENT | TEXTURE.TEXTURE_BINDING | TEXTURE.COPY_SRC });
  return {
    texture,
    view: texture.createView(),
    depth: texture.createView({ aspect: "depth-only" }),
    stencil: texture.createView({ aspect: "stencil-only" }),
  };
}

export function makeTargets(device: GPUDevice, format: GPUTextureFormat, width: number, height: number): Targets {
  const make = (f: GPUTextureFormat): GPUTexture =>
    device.createTexture({ size: [width, height], format: f, usage: TEXTURE.RENDER_ATTACHMENT | TEXTURE.TEXTURE_BINDING | TEXTURE.COPY_SRC });
  const color = make(format);
  const shade = make(format);
  const tags = make("r32uint");
  const passed = depthPair(device, width, height);
  const total = depthPair(device, width, height);
  return {
    width,
    height,
    color,
    colorView: color.createView(),
    shade,
    shadeView: shade.createView(),
    tags,
    tagsView: tags.createView(),
    passed,
    total,
    destroy() {
      for (const t of [color, shade, tags, passed.texture, total.texture]) t.destroy();
    },
  };
}
