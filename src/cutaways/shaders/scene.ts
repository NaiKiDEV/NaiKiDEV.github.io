import { BUFFER, STAGE, TEXTURE, type Gpu } from "./gpu.ts";
import type { ResolvedScene } from "./preset.ts";

export const FLOATS_PER_VERTEX = 8;
export const VERTEX_STRIDE = FLOATS_PER_VERTEX * 4;
export const UNIFORM_SIZE = 256;

export const VERTEX_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: VERTEX_STRIDE,
  attributes: [
    { shaderLocation: 0, offset: 0, format: "float32x3" },
    { shaderLocation: 1, offset: 12, format: "float32x3" },
    { shaderLocation: 2, offset: 24, format: "float32x2" },
  ],
};

export const ATTRIBUTES = [
  { location: 0, name: "position", offset: 0, size: 3 },
  { location: 1, name: "normal", offset: 3, size: 3 },
  { location: 2, name: "uv", offset: 6, size: 2 },
] as const;

export type MeshBuilder = () => Float32Array;

export interface PageData {
  readonly binding: number;
  readonly build: () => ArrayBuffer;
}

export interface SceneOptions {
  readonly meshes?: Readonly<Record<string, MeshBuilder>>;
  readonly data?: readonly PageData[];
  readonly cells?: (count: number) => Float32Array;
  readonly stateful?: boolean;
  readonly image?: () => { width: number; height: number; pixels: Uint8Array };
  readonly mipmaps?: boolean;
}

type Image = { width: number; height: number; pixels: Uint8Array };

export function mipChain(img: Image): Image[] {
  const out: Image[] = [img];
  let cur = img;
  while (cur.width > 1 || cur.height > 1) {
    const width = Math.max(1, cur.width >> 1);
    const height = Math.max(1, cur.height >> 1);
    const pixels = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        for (let c = 0; c < 4; c++) {
          let sum = 0;
          for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
            const sx = Math.min(cur.width - 1, x * 2 + dx);
            const sy = Math.min(cur.height - 1, y * 2 + dy);
            sum += cur.pixels[(sy * cur.width + sx) * 4 + c]!;
          }
          pixels[(y * width + x) * 4 + c] = Math.round(sum / 4);
        }
      }
    }
    cur = { width, height, pixels };
    out.push(cur);
  }
  return out;
}

type V3 = [number, number, number];

function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function pushTriangle(out: number[], verts: [V3, V3, [number, number]][]): void {
  const [a, b, c] = verts as [[V3, V3, [number, number]], [V3, V3, [number, number]], [V3, V3, [number, number]]];
  const face = cross(sub(b[0], a[0]), sub(c[0], a[0]));
  const n: V3 = [a[1][0] + b[1][0] + c[1][0], a[1][1] + b[1][1] + c[1][1], a[1][2] + b[1][2] + c[1][2]];
  const order = dot(face, n) >= 0 ? [a, b, c] : [a, c, b];
  for (const v of order) out.push(...v[0], ...v[1], ...v[2]);
}

export function ring(major = 0.78, minor = 0.3, around = 36, tube = 16): Float32Array {
  const out: number[] = [];
  const at = (i: number, j: number): [V3, V3, [number, number]] => {
    const u = (i / around) * Math.PI * 2;
    const v = (j / tube) * Math.PI * 2;
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const cv = Math.cos(v);
    const sv = Math.sin(v);
    const p: V3 = [(major + minor * cv) * cu, minor * sv, (major + minor * cv) * su];
    const n: V3 = [cv * cu, sv, cv * su];
    return [p, n, [i / around, j / tube]];
  };
  for (let i = 0; i < around; i++) {
    for (let j = 0; j < tube; j++) {
      const a = at(i, j);
      const b = at(i + 1, j);
      const c = at(i + 1, j + 1);
      const d = at(i, j + 1);
      pushTriangle(out, [a, b, c]);
      pushTriangle(out, [a, c, d]);
    }
  }
  return new Float32Array(out);
}

export function cube(size = 0.7): Float32Array {
  const out: number[] = [];
  const s = size;
  const faces: [V3, V3, V3][] = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[-1, 0, 0], [0, 1, 0], [0, 0, -1]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, -1, 0], [0, 0, -1], [1, 0, 0]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  for (const [n, u, v] of faces) {
    const corner = (a: number, b: number): [V3, V3, [number, number]] => [
      [s * (n[0] + a * u[0] + b * v[0]), s * (n[1] + a * u[1] + b * v[1]), s * (n[2] + a * u[2] + b * v[2])],
      n,
      [(a + 1) / 2, (1 - b) / 2],
    ];
    pushTriangle(out, [corner(-1, -1), corner(1, -1), corner(1, 1)]);
    pushTriangle(out, [corner(-1, -1), corner(1, 1), corner(-1, 1)]);
  }
  return new Float32Array(out);
}

export function screen(): Float32Array {
  const v = (x: number, y: number): number[] => [x, y, 0, 0, 0, 1, (x + 1) / 2, (1 - y) / 2];
  return new Float32Array([...v(-1, -1), ...v(1, -1), ...v(1, 1), ...v(-1, -1), ...v(1, 1), ...v(-1, 1)]);
}

export const MESHES: Readonly<Record<string, MeshBuilder>> = { ring: () => ring(), cube: () => cube(), screen };

export function checker(size = 256, tiles = 8): { width: number; height: number; pixels: Uint8Array } {
  const pixels = new Uint8Array(size * size * 4);
  const cell = size / tiles;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const odd = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 1;
      const edge = x % cell === 0 || y % cell === 0;
      const c = edge ? [70, 76, 82] : odd ? [216, 195, 160] : [92, 102, 112];
      const i = (y * size + x) * 4;
      pixels[i] = c[0]!;
      pixels[i + 1] = c[1]!;
      pixels[i + 2] = c[2]!;
      pixels[i + 3] = 255;
    }
  }
  return { width: size, height: size, pixels };
}

export type Mat4 = Float32Array;

function identity(): Mat4 {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + r]! * b[c * 4 + k]!;
      out[c * 4 + r] = sum;
    }
  }
  return out;
}

function rotateX(angle: number): Mat4 {
  const m = identity();
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  m[5] = c;
  m[6] = s;
  m[9] = -s;
  m[10] = c;
  return m;
}

function rotateY(angle: number): Mat4 {
  const m = identity();
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  m[0] = c;
  m[2] = -s;
  m[8] = s;
  m[10] = c;
  return m;
}

function perspective(fov: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fov / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = far / (near - far);
  m[11] = -1;
  m[14] = (near * far) / (near - far);
  return m;
}

function lookAt(eye: V3, target: V3, up: V3): Mat4 {
  const zRaw = sub(eye, target);
  const zl = Math.hypot(...zRaw);
  const z: V3 = [zRaw[0] / zl, zRaw[1] / zl, zRaw[2] / zl];
  const xRaw = cross(up, z);
  const xl = Math.hypot(...xRaw);
  const x: V3 = [xRaw[0] / xl, xRaw[1] / xl, xRaw[2] / xl];
  const y = cross(z, x);
  const m = identity();
  m[0] = x[0];
  m[4] = x[1];
  m[8] = x[2];
  m[1] = y[0];
  m[5] = y[1];
  m[9] = y[2];
  m[2] = z[0];
  m[6] = z[1];
  m[10] = z[2];
  m[12] = -dot(x, eye);
  m[13] = -dot(y, eye);
  m[14] = -dot(z, eye);
  return m;
}

export interface FrameValues {
  readonly viewProj: Mat4;
  readonly model: Mat4;
  readonly light: V3;
  readonly time: number;
  readonly width: number;
  readonly height: number;
}

export function frameValues(scene: ResolvedScene, time: number, width: number, height: number): FrameValues {
  const { distance, tilt, fov } = scene.camera;
  const eye: V3 = [0, Math.sin(tilt) * distance, Math.cos(tilt) * distance];
  const view = lookAt(eye, [0, 0, 0], [0, 1, 0]);
  const proj = perspective(fov, width / Math.max(1, height), 0.1, 20);
  const model = scene.mesh === "screen" ? identity() : multiply(rotateY(time * scene.spin), rotateX(1.05));
  const l: V3 = [0.45, 0.8, 0.4];
  const ll = Math.hypot(...l);
  return { viewProj: multiply(proj, view), model, light: [l[0] / ll, l[1] / ll, l[2] / ll], time, width, height };
}

export function packFrame(v: FrameValues): Float32Array {
  const data = new Float32Array(UNIFORM_SIZE / 4);
  data.set(v.viewProj, 0);
  data.set(v.model, 16);
  data.set(v.light, 32);
  data[35] = v.time;
  data[36] = v.width;
  data[37] = v.height;
  return data;
}

export interface Groups {
  readonly g0: GPUBindGroup;
  readonly g1: GPUBindGroup;
  readonly g2: GPUBindGroup;
  readonly empty: GPUBindGroup;
}

export class Scene {
  readonly device: GPUDevice;
  readonly g0Layout: GPUBindGroupLayout;
  readonly g1Layout: GPUBindGroupLayout;
  readonly g2Layout: GPUBindGroupLayout;
  readonly emptyLayout: GPUBindGroupLayout;
  readonly renderLayout: GPUPipelineLayout;
  readonly computeLayout: GPUPipelineLayout;
  readonly image: GPUTexture;
  readonly sampler: GPUSampler;
  readonly dataBuffers: { binding: number; buffer: GPUBuffer }[] = [];
  mesh: { id: string; buffer: GPUBuffer; data: Float32Array; count: number } | null = null;
  computeTexture: GPUTexture | null = null;
  cells: GPUBuffer | null = null;
  cellCount = 0;
  readonly stateful: boolean;
  private readonly options: SceneOptions;
  private readonly meshes: Readonly<Record<string, MeshBuilder>>;

  constructor(gpu: Gpu, options: SceneOptions = {}) {
    const device = gpu.device;
    this.device = device;
    this.options = options;
    this.stateful = Boolean(options.stateful);
    this.meshes = { ...MESHES, ...options.meshes };
    const all = STAGE.VERTEX | STAGE.FRAGMENT | STAGE.COMPUTE;
    const data = options.data ?? [];
    this.g0Layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: all, buffer: { type: "uniform" } },
        { binding: 1, visibility: all, texture: { sampleType: "float" } },
        { binding: 2, visibility: all, sampler: { type: "filtering" } },
        ...data.map((d) => ({ binding: d.binding, visibility: all, buffer: { type: "read-only-storage" as const } })),
      ],
    });
    this.g1Layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE.COMPUTE, storageTexture: { access: "write-only", format: "rgba8unorm" } },
        { binding: 1, visibility: STAGE.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    this.g2Layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: all, texture: { sampleType: "float" } },
        { binding: 1, visibility: all, buffer: { type: "read-only-storage" } },
      ],
    });
    this.emptyLayout = device.createBindGroupLayout({ entries: [] });
    this.renderLayout = device.createPipelineLayout({ bindGroupLayouts: [this.g0Layout, this.emptyLayout, this.g2Layout] });
    this.computeLayout = device.createPipelineLayout({ bindGroupLayouts: [this.g0Layout, this.g1Layout] });

    const img = (options.image ?? checker)();
    const levels = options.mipmaps ? mipChain(img) : [img];
    this.image = device.createTexture({ size: [img.width, img.height], mipLevelCount: levels.length, format: "rgba8unorm", usage: TEXTURE.TEXTURE_BINDING | TEXTURE.COPY_DST });
    levels.forEach((l, mipLevel) => device.queue.writeTexture({ texture: this.image, mipLevel }, l.pixels as Uint8Array<ArrayBuffer>, { bytesPerRow: l.width * 4 }, [l.width, l.height]));
    this.sampler = device.createSampler({ magFilter: "linear", minFilter: "linear", ...(options.mipmaps ? { mipmapFilter: "linear" as const } : {}), addressModeU: "repeat", addressModeV: "repeat" });
    for (const d of data) {
      const bytes = d.build();
      const buffer = device.createBuffer({ size: Math.max(16, Math.ceil(bytes.byteLength / 16) * 16), usage: BUFFER.STORAGE | BUFFER.COPY_DST });
      device.queue.writeBuffer(buffer, 0, bytes);
      this.dataBuffers.push({ binding: d.binding, buffer });
    }
  }

  hasMesh(id: string): boolean {
    return id in this.meshes;
  }

  prepare(scene: ResolvedScene, resetCells: boolean): boolean {
    let changed = false;
    if (!this.mesh || this.mesh.id !== scene.mesh) {
      const build = this.meshes[scene.mesh] ?? this.meshes.ring!;
      const data = build();
      const buffer = this.device.createBuffer({ size: data.byteLength, usage: BUFFER.VERTEX | BUFFER.STORAGE | BUFFER.COPY_DST });
      this.device.queue.writeBuffer(buffer, 0, data);
      this.mesh = { id: scene.mesh, buffer, data, count: data.length / FLOATS_PER_VERTEX };
      changed = true;
    }
    const size = scene.compute?.texture ?? [256, 256];
    if (!this.computeTexture || this.computeTexture.width !== size[0] || this.computeTexture.height !== size[1]) {
      this.computeTexture = this.device.createTexture({
        size: [size[0], size[1]],
        format: "rgba8unorm",
        usage: TEXTURE.STORAGE_BINDING | TEXTURE.TEXTURE_BINDING | TEXTURE.COPY_SRC,
      });
      changed = true;
    }
    if (!this.cells || this.cellCount !== scene.cells) {
      this.cells = this.device.createBuffer({ size: scene.cells * 16, usage: BUFFER.STORAGE | BUFFER.COPY_DST | BUFFER.COPY_SRC });
      this.cellCount = scene.cells;
      resetCells = true;
      changed = true;
    }
    if (resetCells) {
      const init = this.options.cells?.(scene.cells) ?? new Float32Array(scene.cells * 4);
      this.device.queue.writeBuffer(this.cells, 0, init as Float32Array<ArrayBuffer>);
    }
    return changed;
  }

  groups(uniform: GPUBuffer): Groups {
    const device = this.device;
    const g0 = device.createBindGroup({
      layout: this.g0Layout,
      entries: [
        { binding: 0, resource: { buffer: uniform } },
        { binding: 1, resource: this.image.createView() },
        { binding: 2, resource: this.sampler },
        ...this.dataBuffers.map((d) => ({ binding: d.binding, resource: { buffer: d.buffer } })),
      ],
    });
    const g1 = device.createBindGroup({
      layout: this.g1Layout,
      entries: [
        { binding: 0, resource: this.computeTexture!.createView() },
        { binding: 1, resource: { buffer: this.cells! } },
      ],
    });
    const g2 = device.createBindGroup({
      layout: this.g2Layout,
      entries: [
        { binding: 0, resource: this.computeTexture!.createView() },
        { binding: 1, resource: { buffer: this.cells! } },
      ],
    });
    const empty = device.createBindGroup({ layout: this.emptyLayout, entries: [] });
    return { g0, g1, g2, empty };
  }
}
