const FRAME = `struct Frame {
  view_proj: mat4x4f,
  model: mat4x4f,
  light: vec3f,
  time: f32,
  resolution: vec2f,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var image: texture_2d<f32>;
@group(0) @binding(2) var image_sampler: sampler;`;

const VERTEX_IN = `struct VertexIn {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
}`;

const VERTEX_IN_INDEX = `struct VertexIn {
  @builtin(vertex_index) index: u32,
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
}`;

const LIT_IO = `struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) normal: vec3f,
  @location(1) uv: vec2f,
}

struct FragmentIn {
  @builtin(position) pixel: vec4f,
  @location(0) normal: vec3f,
  @location(1) uv: vec2f,
}`;

const LIT_VERTEX = `@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let world = frame.model * vec4f(in.position, 1.0);
  var out: VertexOut;
  out.clip = frame.view_proj * world;
  out.normal = (frame.model * vec4f(in.normal, 0.0)).xyz;
  out.uv = in.uv * vec2f(4.0, 1.0);
  return out;
}`;

const LIT = `@fragment
fn fs_main(in: FragmentIn) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let diffuse = max(dot(n, frame.light), 0.0);
  let base = textureSample(image, image_sampler, in.uv);
  return vec4f(base.rgb * (0.3 + 0.7 * diffuse), 1.0);
}`;

const FLOOR_IO = `struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(linear) uv_linear: vec2f,
  @location(2) @interpolate(flat) side: u32,
}

struct FragmentIn {
  @builtin(position) pixel: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(linear) uv_linear: vec2f,
  @location(2) @interpolate(flat) side: u32,
}`;

const FLOOR_VERTEX = `@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.clip = frame.view_proj * vec4f(in.position, 1.0);
  out.uv = in.uv;
  out.uv_linear = in.uv;
  out.side = select(0u, 1u, in.position.x > 0.0);
  return out;
}`;

const INTERPOLATED = `@fragment
fn fs_main(in: FragmentIn) -> @location(0) vec4f {
  let uv = select(in.uv, in.uv_linear, in.side == 1u);
  let base = textureSample(image, image_sampler, uv);
  return vec4f(base.rgb, 1.0);
}`;

const SAMPLED = `@fragment
fn fs_main(in: FragmentIn) -> @location(0) vec4f {
  let filtered = textureSample(image, image_sampler, in.uv);
  let level0 = textureSampleLevel(image, image_sampler, in.uv, 0.0);
  let right = in.pixel.x > frame.resolution.x * 0.5;
  return vec4f(select(filtered, level0, right).rgb, 1.0);
}`;

const FACING_IO = `struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) normal: vec3f,
  @location(1) uv: vec2f,
}

struct FragmentIn {
  @builtin(position) pixel: vec4f,
  @builtin(front_facing) front: bool,
  @location(0) normal: vec3f,
  @location(1) uv: vec2f,
}`;

const TUBE_VERTEX = `@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let world = frame.model * vec4f(in.position, 1.0);
  var out: VertexOut;
  out.clip = frame.view_proj * world;
  out.normal = (frame.model * vec4f(in.normal, 0.0)).xyz;
  out.uv = in.uv;
  return out;
}`;

const FACING = `@fragment
fn fs_main(in: FragmentIn) -> @location(0) vec4f {
  let base = textureSample(image, image_sampler, in.uv);
  let n = normalize(in.normal);
  let outside = base.rgb * (0.3 + 0.7 * max(dot(n, frame.light), 0.0));
  let stripe = step(0.5, fract((in.pixel.x + in.pixel.y) / 12.0));
  let inside = mix(vec3f(0.16, 0.2, 0.24), vec3f(0.36, 0.56, 0.64), stripe);
  return vec4f(select(inside, outside, in.front), 1.0);
}`;

const OUTPUTS = `struct FragmentOut {
  @location(0) color: vec4f,
  @location(1) normal: vec4f,
}

@fragment
fn fs_main(in: FragmentIn) -> FragmentOut {
  let base = textureSample(image, image_sampler, in.uv);
  if (base.r > 0.6) {
    discard;
  }
  let n = normalize(in.normal) * select(-1.0, 1.0, in.front);
  let diffuse = max(dot(n, frame.light), 0.0);
  var out: FragmentOut;
  out.color = vec4f(base.rgb * (0.3 + 0.7 * diffuse), 1.0);
  out.normal = vec4f(n * 0.5 + 0.5, 1.0);
  return out;
}`;

const WORLD_IO = `struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) uv: vec2f,
}

struct FragmentIn {
  @builtin(position) pixel: vec4f,
  @location(0) world: vec3f,
  @location(1) uv: vec2f,
}`;

const WORLD_VERTEX = `@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let world = frame.model * vec4f(in.position, 1.0);
  var out: VertexOut;
  out.clip = frame.view_proj * world;
  out.world = world.xyz;
  out.uv = in.uv * vec2f(4.0, 1.0);
  return out;
}`;

const FACETED = `@fragment
fn fs_main(in: FragmentIn) -> @location(0) vec4f {
  let n = normalize(cross(dpdy(in.world), dpdx(in.world)));
  let diffuse = max(dot(n, frame.light), 0.0);
  let base = textureSample(image, image_sampler, in.uv);
  return vec4f(base.rgb * (0.3 + 0.7 * diffuse), 1.0);
}`;

const UNIFORM = `@fragment
fn fs_main(in: FragmentIn) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let diffuse = max(dot(n, frame.light), 0.0);
  let dx = dpdx(in.uv);
  let dy = dpdy(in.uv);
  var base = vec4f(0.36, 0.56, 0.64, 1.0);
  if (in.uv.y > 0.25) {
    base = textureSampleGrad(image, image_sampler, in.uv, dx, dy);
  }
  return vec4f(base.rgb * (0.3 + 0.7 * diffuse), 1.0);
}`;

const CARD_IO = `struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) card: u32,
}

struct FragmentIn {
  @builtin(position) pixel: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) card: u32,
}`;

const CARD_VERTEX = `@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let aspect = frame.resolution.y / frame.resolution.x;
  var out: VertexOut;
  out.clip = vec4f(in.position.x * aspect, in.position.yz, 1.0);
  out.uv = in.uv;
  out.card = in.index / 6u;
  return out;
}`;

const EARLY = `fn grain(uv: vec2f, seed: f32) -> f32 {
  var sum = 0.0;
  for (var i = 1; i <= 2000; i++) {
    let k = f32(i);
    sum += sin(uv.x * k * 0.37 + seed) * cos(uv.y * k * 0.23 - seed);
  }
  return sum / 2000.0;
}

struct FragmentOut {
  @location(0) color: vec4f,
  @builtin(frag_depth) depth: f32,
}

@fragment
fn fs_main(in: FragmentIn) -> FragmentOut {
  let tone = 0.35 + 0.08 * f32(in.card);
  let shade = 0.8 + 0.2 * grain(in.uv * 30.0, f32(in.card));
  var out: FragmentOut;
  out.color = vec4f(vec3f(tone * 0.9, tone, tone * 1.1) * shade, 1.0);
  out.depth = in.pixel.z;
  return out;
}`;

const PLAIN_VERTEX = `@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.clip = frame.view_proj * vec4f(in.position, 1.0);
  out.uv = in.uv;
  return out;
}`;

const SCREEN_VERTEX = `@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.clip = vec4f(in.position.xy, 0.0, 1.0);
  out.uv = in.uv;
  return out;
}`;

const UV_IO = `struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
}

struct FragmentIn {
  @builtin(position) pixel: vec4f,
  @location(0) uv: vec2f,
}`;

const POST = `@fragment
fn fs_main(in: FragmentIn) -> @location(0) vec4f {
  let aspect = frame.resolution.x / frame.resolution.y;
  let p = (in.uv * 2.0 - 1.0) * vec2f(aspect, 1.0);
  let r2 = dot(p, p);
  let warped = p * (1.0 + 0.12 * r2);
  let base = textureSample(image, image_sampler, warped * 0.6 + frame.time * 0.03);
  let vignette = 1.0 - 0.3 * r2;
  return vec4f(base.rgb * vignette, 1.0);
}`;

const GLOW = `@fragment
fn fs_main(in: FragmentIn) -> @location(0) vec4f {
  let d = length(in.uv * 2.0 - 1.0);
  let glow = pow(clamp(1.0 - d, 0.0, 1.0), 1.6);
  let tints = array(
    vec3f(0.85, 0.55, 0.3),
    vec3f(0.3, 0.6, 0.85),
    vec3f(0.5, 0.8, 0.45),
  );
  let tint = tints[in.card % 3u];
  return vec4f(tint * glow, 1.0);
}`;

function module(...parts: string[]): string {
  return parts.join("\n\n") + "\n";
}

export const LIT_RING = module(FRAME, VERTEX_IN, LIT_IO, LIT_VERTEX, LIT);
export const FLOOR_INTERPOLATED = module(FRAME, VERTEX_IN, FLOOR_IO, FLOOR_VERTEX, INTERPOLATED);
export const FLOOR_SAMPLED = module(FRAME, VERTEX_IN, UV_IO, PLAIN_VERTEX, SAMPLED);
export const TUBE_FACING = module(FRAME, VERTEX_IN, FACING_IO, TUBE_VERTEX, FACING);
export const RING_OUTPUTS = module(FRAME, VERTEX_IN, FACING_IO, LIT_VERTEX, OUTPUTS);
export const RING_FACETED = module(FRAME, VERTEX_IN, WORLD_IO, WORLD_VERTEX, FACETED);
export const RING_UNIFORM = module(FRAME, VERTEX_IN, LIT_IO, LIT_VERTEX, UNIFORM);
export const CARDS_EARLY = module(FRAME, VERTEX_IN_INDEX, CARD_IO, CARD_VERTEX, EARLY);
export const SCREEN_POST = module(FRAME, VERTEX_IN, UV_IO, SCREEN_VERTEX, POST);
export const SPRITES_GLOW = module(FRAME, VERTEX_IN_INDEX, CARD_IO, CARD_VERTEX, GLOW);
