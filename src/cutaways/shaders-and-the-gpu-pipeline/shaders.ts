const FRAME = `struct Frame {
  view_proj: mat4x4f,
  model: mat4x4f,
  light: vec3f,
  time: f32,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var image: texture_2d<f32>;
@group(0) @binding(2) var image_sampler: sampler;`;

const IO = `struct VertexIn {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
}

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) normal: vec3f,
  @location(1) uv: vec2f,
}`;

const VERTEX = `@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let world = frame.model * vec4f(in.position, 1.0);
  var out: VertexOut;
  out.clip = frame.view_proj * world;
  out.normal = (frame.model * vec4f(in.normal, 0.0)).xyz;
  out.uv = in.uv;
  return out;
}`;

const LIT = `@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let diffuse = max(dot(n, frame.light), 0.0);
  let uv = in.uv * vec2f(4.0, 1.0);
  let base = textureSample(image, image_sampler, uv);
  return vec4f(base.rgb * (0.3 + 0.7 * diffuse), 1.0);
}`;

const INTERPOLATED = `@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let diffuse = max(dot(n, frame.light), 0.0);
  let base = vec3f(in.uv, 1.0) * 0.6 + 0.25;
  return vec4f(base * (0.3 + 0.7 * diffuse), 1.0);
}`;

const TRANSLUCENT = `@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let diffuse = abs(dot(n, frame.light));
  let uv = in.uv * vec2f(4.0, 1.0);
  let base = textureSample(image, image_sampler, uv);
  let color = base.rgb * (0.3 + 0.7 * diffuse);
  return vec4f(color, 0.55);
}`;

const COMPUTE = `@group(1) @binding(0)
var pattern_out: texture_storage_2d<rgba8unorm, write>;
@group(2) @binding(0)
var pattern: texture_2d<f32>;

@compute @workgroup_size(8, 8)
fn cs_main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(pattern_out);
  if (id.x >= size.x || id.y >= size.y) {
    return;
  }
  let uv = vec2f(id.xy) / vec2f(size);
  let wave = sin(uv.x * 37.7 + frame.time * 2.0);
  let band = step(0.0, wave + 0.6 * sin(uv.y * 12.6));
  let dark = vec3f(0.36, 0.4, 0.44);
  let light = vec3f(0.85, 0.76, 0.63);
  let color = mix(dark, light, band);
  textureStore(pattern_out, id.xy, vec4f(color, 1.0));
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let diffuse = max(dot(n, frame.light), 0.0);
  let base = textureSample(pattern, image_sampler, in.uv);
  return vec4f(base.rgb * (0.3 + 0.7 * diffuse), 1.0);
}`;

const BRANCH = `fn waves(p: vec2f) -> f32 {
  var sum = 0.0;
  for (var i = 1; i <= 2000; i++) {
    sum += sin(p.x * f32(i) + p.y);
  }
  return sum / 2000.0;
}

fn rings(p: vec2f) -> f32 {
  var sum = 0.0;
  for (var i = 1; i <= 2000; i++) {
    sum += cos(length(p - 0.5) * f32(i));
  }
  return sum / 2000.0;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let diffuse = max(dot(n, frame.light), 0.0);
  let stripe = u32(in.clip.x + in.clip.y * 0.5) / 16u;
  var tint: vec3f;
  if (stripe % 2u == 0u) {
    tint = vec3f(0.85, 0.76, 0.63) * (0.9 + 0.1 * waves(in.uv));
  } else {
    tint = vec3f(0.5, 0.75, 0.85) * (0.9 + 0.1 * rings(in.uv));
  }
  return vec4f(tint * (0.3 + 0.7 * diffuse), 1.0);
}`;

function module(...parts: string[]): string {
  return parts.join("\n\n") + "\n";
}

export const BASE = module(FRAME, IO, VERTEX, LIT);
export const UV = module(FRAME, IO, VERTEX, INTERPOLATED);
export const GLASS = module(FRAME, IO, VERTEX, TRANSLUCENT);
export const COMPUTED = module(FRAME, IO, VERTEX, COMPUTE);
export const DIVERGENT = module(FRAME, IO, VERTEX, BRANCH);
