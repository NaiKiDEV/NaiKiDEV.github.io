import { BUFFER, STAGE, type Gpu } from "../../shaders/gpu.ts";
import type { Mat4, V3 } from "../../shaders/matrix.ts";
import { ink, type Tone } from "../../shaders/palette.ts";
import { DEPTH_FORMAT } from "../../shaders/program.ts";
import type { Groups, Scene } from "../../shaders/scene.ts";
import type { Box } from "../../shaders/sheet.ts";
import { BACKING } from "./kit.ts";

export const JOINT_TONES: readonly Tone[] = ["blue", "sand", "violet"];

const CODE = `struct Bones {
  panel: mat4x4f,
  view_proj: mat4x4f,
  spots: array<vec4f, 4>,
  tones: array<vec4f, 4>,
  viewport: vec2f,
  scale: f32,
  vertex: f32,
}
struct Skin {
  joints: vec4u,
  weights: vec4f,
}
@group(0) @binding(4) var<storage, read> skin: array<Skin>;
@group(2) @binding(1) var<storage, read> pose: array<vec4f>;
@group(3) @binding(0) var<uniform> B: Bones;
@group(3) @binding(1) var<storage, read> mesh: array<f32>;

struct Mark {
  @builtin(position) clip: vec4f,
  @location(0) color: vec4f,
  @location(1) at: vec2f,
  @location(2) @interpolate(flat) half: vec2f,
}

fn joint(j: u32) -> mat4x4f {
  return mat4x4f(pose[j * 4u], pose[j * 4u + 1u], pose[j * 4u + 2u], pose[j * 4u + 3u]);
}

fn put(world: vec4f) -> vec2f {
  let h = B.panel * B.view_proj * world;
  return h.xy / h.w * B.viewport * 0.5;
}

fn stored(i: u32) -> vec4f {
  return vec4f(mesh[i * 8u], mesh[i * 8u + 1u], mesh[i * 8u + 2u], 1.0);
}

fn alone(k: u32) -> vec4f {
  let i = u32(B.vertex);
  return joint(skin[i].joints[k]) * stored(i);
}

fn blended() -> vec4f {
  let i = u32(B.vertex);
  var sum = vec4f(0.0);
  for (var k = 0u; k < 4u; k++) {
    sum += skin[i].weights[k] * alone(k);
  }
  return sum;
}

fn bar(corner: u32, a: vec2f, b: vec2f, width: f32, color: vec4f) -> Mark {
  let along = b - a;
  let len = max(length(along), 0.001);
  let dir = along / len;
  let side = vec2f(-dir.y, dir.x);
  let v = f32((corner >> 1u) & 1u) * 2.0 - 1.0;
  let reach = width * 0.5 + 1.0;
  var m: Mark;
  m.clip = vec4f((a + dir * (f32(corner & 1u) * len) + side * v * reach) / (B.viewport * 0.5), 0.0, 1.0);
  m.color = color;
  m.at = vec2f(0.0, v * reach);
  m.half = vec2f(width * 0.5, 0.0);
  return m;
}

fn disc(corner: u32, a: vec2f, radius: f32, hollow: f32, color: vec4f) -> Mark {
  let s = vec2f(f32(corner & 1u), f32((corner >> 1u) & 1u)) * 2.0 - 1.0;
  let reach = radius + 1.0;
  var m: Mark;
  m.clip = vec4f((a + s * reach) / (B.viewport * 0.5), 0.0, 1.0);
  m.color = color;
  m.at = s * reach;
  m.half = vec2f(radius, hollow);
  return m;
}

fn nowhere() -> Mark {
  var m: Mark;
  m.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  return m;
}

@vertex
fn bones_vs(@builtin(vertex_index) corner: u32, @builtin(instance_index) n: u32) -> Mark {
  let s = B.scale;
  if (n < 6u) {
    let j = n / 2u;
    let a = put(joint(j) * B.spots[j]);
    if (n % 2u == 0u) {
      return bar(corner, a, put(joint(j) * B.spots[j + 1u]), 2.0 * s, B.tones[j]);
    }
    return disc(corner, a, 5.0 * s, 1.5 * s, B.tones[j]);
  }
  if (B.vertex < 0.0) {
    return nowhere();
  }
  let k = (n - 6u) / 2u;
  let weight = skin[u32(B.vertex)].weights[k];
  if (weight <= 0.0) {
    return nowhere();
  }
  let tone = B.tones[skin[u32(B.vertex)].joints[k]];
  let a = put(alone(k));
  if (n % 2u == 0u) {
    return bar(corner, a, put(blended()), 1.2 * s, vec4f(tone.rgb, 0.9));
  }
  return disc(corner, a, (2.5 + 5.0 * sqrt(weight)) * s, 1.5 * s, tone);
}

@fragment
fn bones_fs(m: Mark) -> @location(0) vec4f {
  let far = select(abs(m.at.y), length(m.at), m.half.y > 0.0);
  var a = clamp(m.half.x - far + 0.5, 0.0, 1.0);
  if (m.half.y > 0.0) {
    a *= clamp(far - (m.half.x - m.half.y) + 0.5, 0.0, 1.0);
  }
  return vec4f(m.color.rgb, 1.0) * a * m.color.a;
}
`;

const FLOATS = 68;

export class Bones {
  private readonly scene: Scene;
  private readonly pipeline: GPURenderPipeline;
  private readonly layout: GPUBindGroupLayout;
  private readonly uniform: GPUBuffer;
  private mesh: GPUBuffer | null = null;
  private group: GPUBindGroup | null = null;

  private constructor(scene: Scene, pipeline: GPURenderPipeline, layout: GPUBindGroupLayout) {
    this.scene = scene;
    this.pipeline = pipeline;
    this.layout = layout;
    this.uniform = scene.device.createBuffer({ size: FLOATS * 4, usage: BUFFER.UNIFORM | BUFFER.COPY_DST });
  }

  static async create(gpu: Gpu, scene: Scene): Promise<Bones> {
    const { device, format } = gpu;
    const layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE.VERTEX, buffer: { type: "uniform" } },
        { binding: 1, visibility: STAGE.VERTEX, buffer: { type: "read-only-storage" } },
      ],
    });
    const module = device.createShaderModule({ code: CODE });
    const blend: GPUBlendComponent = { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" };
    const pipeline = await device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [scene.g0Layout, scene.emptyLayout, scene.g2Layout, layout] }),
      vertex: { module, entryPoint: "bones_vs" },
      fragment: { module, entryPoint: "bones_fs", targets: [{ format, blend: { color: blend, alpha: blend } }] },
      primitive: { topology: "triangle-strip" },
      multisample: { count: BACKING.samples ?? 1 },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: "always" },
    });
    return new Bones(scene, pipeline, layout);
  }

  draw(pass: GPURenderPassEncoder, groups: Groups, box: Box, panel: Mat4, viewProj: Mat4, spots: readonly V3[], vertex: number, scale: number): void {
    const mesh = this.scene.mesh?.buffer;
    if (!mesh) return;
    if (this.mesh !== mesh || !this.group) {
      this.mesh = mesh;
      this.group = this.scene.device.createBindGroup({
        layout: this.layout,
        entries: [
          { binding: 0, resource: { buffer: this.uniform } },
          { binding: 1, resource: { buffer: mesh } },
        ],
      });
    }
    const f = new Float32Array(FLOATS);
    f.set(panel, 0);
    f.set(viewProj, 16);
    spots.slice(0, 4).forEach((p, i) => f.set([...p, 1], 32 + i * 4));
    JOINT_TONES.forEach((t, i) => f.set(ink(t), 48 + i * 4));
    f.set([box.w, box.h, scale, vertex], 64);
    this.scene.device.queue.writeBuffer(this.uniform, 0, f);
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, groups.g0);
    pass.setBindGroup(1, groups.empty);
    pass.setBindGroup(2, groups.g2);
    pass.setBindGroup(3, this.group);
    pass.setViewport(box.x, box.y, box.w, box.h, 0, 1);
    pass.draw(4, 14);
  }
}
