export const BUFFER = {
  MAP_READ: 0x1,
  MAP_WRITE: 0x2,
  COPY_SRC: 0x4,
  COPY_DST: 0x8,
  INDEX: 0x10,
  VERTEX: 0x20,
  UNIFORM: 0x40,
  STORAGE: 0x80,
  INDIRECT: 0x100,
  QUERY_RESOLVE: 0x200,
} as const;

export const TEXTURE = {
  COPY_SRC: 0x1,
  COPY_DST: 0x2,
  TEXTURE_BINDING: 0x4,
  STORAGE_BINDING: 0x8,
  RENDER_ATTACHMENT: 0x10,
} as const;

export const STAGE = {
  VERTEX: 0x1,
  FRAGMENT: 0x2,
  COMPUTE: 0x4,
} as const;

export const MAP_READ = 0x1;

export interface Gpu {
  readonly device: GPUDevice;
  readonly format: GPUTextureFormat;
  readonly timestamps: boolean;
  readonly subgroups: { readonly min: number; readonly max: number } | null;
}

export async function requestGpu(): Promise<Gpu | null> {
  const gpu = typeof navigator !== "undefined" ? navigator.gpu : undefined;
  if (!gpu) return null;
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return null;
    const timestamps = adapter.features.has("timestamp-query");
    const features: GPUFeatureName[] = timestamps ? ["timestamp-query"] : [];
    const device = await adapter.requestDevice({ requiredFeatures: features });
    const info = adapter.info as GPUAdapterInfo & { subgroupMinSize?: number; subgroupMaxSize?: number };
    const subgroups = info && typeof info.subgroupMinSize === "number" && info.subgroupMinSize > 0 ? { min: info.subgroupMinSize, max: info.subgroupMaxSize ?? info.subgroupMinSize } : null;
    return { device, format: gpu.getPreferredCanvasFormat(), timestamps, subgroups };
  } catch {
    return null;
  }
}

export async function readBuffer(device: GPUDevice, source: GPUBuffer, size: number, offset = 0): Promise<ArrayBuffer> {
  const staging = device.createBuffer({ size, usage: BUFFER.MAP_READ | BUFFER.COPY_DST });
  const encoder = device.createCommandEncoder();
  encoder.copyBufferToBuffer(source, offset, staging, 0, size);
  device.queue.submit([encoder.finish()]);
  await staging.mapAsync(MAP_READ);
  const copy = staging.getMappedRange().slice(0);
  staging.unmap();
  staging.destroy();
  return copy;
}

export async function mapped(buffer: GPUBuffer): Promise<ArrayBuffer> {
  await buffer.mapAsync(MAP_READ);
  const copy = buffer.getMappedRange().slice(0);
  buffer.unmap();
  buffer.destroy();
  return copy;
}

export function staging(device: GPUDevice, size: number): GPUBuffer {
  return device.createBuffer({ size: Math.max(4, Math.ceil(size / 4) * 4), usage: BUFFER.MAP_READ | BUFFER.COPY_DST });
}

export function rowPitch(bytesPerRow: number): number {
  return Math.ceil(bytesPerRow / 256) * 256;
}
