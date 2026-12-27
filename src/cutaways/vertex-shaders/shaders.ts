const FRAME = `struct Frame {
  view_proj: mat4x4f,
  model: mat4x4f,
  light: vec3f,
  time: f32,
  resolution: vec2f,
}

@group(0) @binding(0) var<uniform> frame: Frame;`;

const RING_IN = `struct VertexIn {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
}`;

const RING_OUT = `struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
}`;

const RING_VS = `@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let world = frame.model * vec4f(in.position, 1.0);
  var out: VertexOut;
  out.clip = frame.view_proj * world;
  out.world = world.xyz;
  out.normal = (frame.model * vec4f(in.normal, 0.0)).xyz;
  out.uv = in.uv;
  return out;
}`;

const STRETCH_VS = `const scale = vec3f(1.0, 2.2, 1.0);

@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let world = frame.model * vec4f(in.position * scale, 1.0);
  var out: VertexOut;
  out.clip = frame.view_proj * world;
  out.world = world.xyz;
  out.normal = (frame.model * vec4f(in.normal / scale, 0.0)).xyz;
  out.uv = in.uv;
  return out;
}`;

const TEXTURE = `@group(0) @binding(1) var image: texture_2d<f32>;
@group(0) @binding(2) var image_sampler: sampler;

const lamp = vec3f(0.78, 0.26, 0.45);`;

const RING_FS = `${TEXTURE}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let to_lamp = lamp - in.world;
  let falloff = 1.0 / (1.0 + 20.0 * dot(to_lamp, to_lamp));
  let pool = max(dot(n, normalize(to_lamp)), 0.0) * falloff;
  let light = 0.22 + 0.3 * max(dot(n, frame.light), 0.0) + 1.7 * pool;
  let base = textureSample(image, image_sampler, in.uv * vec2f(4.0, 1.0));
  return vec4f(base.rgb * light, 1.0);
}
`;

const LIT_OUT = `struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) light: f32,
}`;

const LIT_VS = `const lamp = vec3f(0.78, 0.26, 0.45);

@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let world = frame.model * vec4f(in.position, 1.0);
  let n = normalize((frame.model * vec4f(in.normal, 0.0)).xyz);
  let to_lamp = lamp - world.xyz;
  let falloff = 1.0 / (1.0 + 20.0 * dot(to_lamp, to_lamp));
  let pool = max(dot(n, normalize(to_lamp)), 0.0) * falloff;
  var out: VertexOut;
  out.clip = frame.view_proj * world;
  out.light = 0.22 + 0.3 * max(dot(n, frame.light), 0.0) + 1.7 * pool;
  return out;
}`;

const LIT_FS = `@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  return vec4f(vec3f(0.85, 0.76, 0.63) * in.light, 1.0);
}
`;

const PLAIN_FS = `const lamp = vec3f(0.78, 0.26, 0.45);

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let to_lamp = lamp - in.world;
  let falloff = 1.0 / (1.0 + 20.0 * dot(to_lamp, to_lamp));
  let pool = max(dot(n, normalize(to_lamp)), 0.0) * falloff;
  let light = 0.22 + 0.3 * max(dot(n, frame.light), 0.0) + 1.7 * pool;
  return vec4f(vec3f(0.85, 0.76, 0.63) * light, 1.0);
}
`;

const CUBES_VS = `struct Instance {
  offset: vec3f,
  scale: f32,
  tint: vec4f,
}

@group(0) @binding(3) var<storage, read> instances: array<Instance>;

struct VertexIn {
  @builtin(instance_index) instance: u32,
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
}

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) normal: vec3f,
  @location(1) @interpolate(flat) tint: vec3f,
}

@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let item = instances[in.instance];
  let turned = frame.model * vec4f(in.position * item.scale, 1.0);
  let world = vec4f(turned.xyz + item.offset, 1.0);
  var out: VertexOut;
  out.clip = frame.view_proj * world;
  out.normal = (frame.model * vec4f(in.normal, 0.0)).xyz;
  out.tint = item.tint.rgb;
  return out;
}`;

const CUBES_FS = `@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let diffuse = max(dot(n, frame.light), 0.0);
  return vec4f(in.tint * (0.3 + 0.7 * diffuse), 1.0);
}
`;

const WAVES_VS = `struct VertexIn {
  @location(0) position: vec3f,
}

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) normal: vec3f,
  @location(1) height: f32,
}

const amplitude = 0.06;
const k1 = vec2f(5.0, 1.6);
const k2 = vec2f(-2.2, 6.4);

@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let p = in.position.xz;
  let a = dot(k1, p) - frame.time * 1.8;
  let b = dot(k2, p) - frame.time * 2.3;
  let height = amplitude * (sin(a) + 0.5 * sin(b));
  let slope = amplitude * (cos(a) * k1 + 0.5 * cos(b) * k2);
  var out: VertexOut;
  out.clip = frame.view_proj * vec4f(p.x, height, p.y, 1.0);
  out.normal = normalize(vec3f(-slope.x, 1.0, -slope.y));
  out.height = height;
  return out;
}`;

const WAVES_FS = `@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let diffuse = max(dot(n, frame.light), 0.0);
  let deep = vec3f(0.1, 0.27, 0.38);
  let crest = vec3f(0.55, 0.78, 0.86);
  let base = mix(deep, crest, clamp(in.height * 5.0 + 0.5, 0.0, 1.0));
  return vec4f(base * (0.35 + 0.65 * diffuse), 1.0);
}
`;

const SKIN_VS = `struct Skin {
  joints: vec4u,
  weights: vec4f,
}

@group(0) @binding(4) var<storage, read> skin: array<Skin>;
@group(2) @binding(1) var<storage, read> pose: array<vec4f>;

struct VertexIn {
  @builtin(vertex_index) index: u32,
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
}

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) normal: vec3f,
}

fn joint(j: u32) -> mat4x4f {
  return mat4x4f(pose[j * 4u], pose[j * 4u + 1u], pose[j * 4u + 2u], pose[j * 4u + 3u]);
}

@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let s = skin[in.index];
  var skinned = vec4f(0.0);
  var normal = vec3f(0.0);
  for (var i = 0u; i < 4u; i++) {
    let m = joint(s.joints[i]);
    skinned += s.weights[i] * (m * vec4f(in.position, 1.0));
    normal += s.weights[i] * (m * vec4f(in.normal, 0.0)).xyz;
  }
  var out: VertexOut;
  out.clip = frame.view_proj * skinned;
  out.normal = normal;
  return out;
}`;

const SKIN_FS = `@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let diffuse = max(dot(n, frame.light), 0.0);
  return vec4f(vec3f(0.85, 0.76, 0.63) * (0.3 + 0.7 * diffuse), 1.0);
}
`;

const POSE = `@group(1) @binding(1) var<storage, read_write> pose_out: array<vec4f>;

fn bend(pivot: vec2f, angle: f32) -> mat4x4f {
  let c = cos(angle);
  let s = sin(angle);
  let shift = pivot - mat2x2f(c, s, -s, c) * pivot;
  return mat4x4f(
    vec4f(c, s, 0.0, 0.0),
    vec4f(-s, c, 0.0, 0.0),
    vec4f(0.0, 0.0, 1.0, 0.0),
    vec4f(shift, 0.0, 1.0),
  );
}

fn store(j: u32, m: mat4x4f) {
  pose_out[j * 4u] = m[0];
  pose_out[j * 4u + 1u] = m[1];
  pose_out[j * 4u + 2u] = m[2];
  pose_out[j * 4u + 3u] = m[3];
}

@compute @workgroup_size(1)
fn pose_main() {
  let angle = sin(frame.time * 1.2) * 0.75;
  let elbow = bend(vec2f(0.0, -0.12), angle);
  store(0u, bend(vec2f(0.0), 0.0));
  store(1u, elbow);
  store(2u, elbow * bend(vec2f(0.0, 0.4), angle * 0.9));
}
`;

const SPRITES_VS = `struct VertexIn {
  @location(0) center: vec3f,
  @location(2) corner: vec2f,
}

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) corner: vec2f,
}

const half_size = 15.0;

@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let corner = in.corner * 2.0 - 1.0;
  var clip = frame.view_proj * frame.model * vec4f(in.center, 1.0);
  let pixels = corner * half_size;
  clip += vec4f(pixels * 2.0 / frame.resolution * clip.w, 0.0, 0.0);
  var out: VertexOut;
  out.clip = clip;
  out.corner = corner;
  return out;
}`;

const SPRITES_FS = `@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let d = length(in.corner);
  if (d > 1.0) {
    discard;
  }
  return vec4f(vec3f(0.5, 0.75, 0.85) * (1.0 - 0.45 * d * d), 1.0);
}
`;

function module(...parts: string[]): string {
  return parts.join("\n\n") + "\n";
}

export const RING = { vertex: module(FRAME, RING_IN, RING_OUT, RING_VS), fragment: RING_FS };
export const STRETCHED = { vertex: module(FRAME, RING_IN, RING_OUT, STRETCH_VS), fragment: RING_FS };
export const PER_VERTEX = { vertex: module(FRAME, RING_IN, LIT_OUT, LIT_VS), fragment: LIT_FS };
export const PER_FRAGMENT = { vertex: module(FRAME, RING_IN, RING_OUT, RING_VS), fragment: PLAIN_FS };
export const CUBES = { vertex: module(FRAME, CUBES_VS), fragment: CUBES_FS };
export const WAVES = { vertex: module(FRAME, WAVES_VS), fragment: WAVES_FS };
export const SKINNED = { vertex: module(FRAME, SKIN_VS), fragment: SKIN_FS, pose: POSE };
export const SPRITES = { vertex: module(FRAME, SPRITES_VS), fragment: SPRITES_FS };
