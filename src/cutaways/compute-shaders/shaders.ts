const FRAME = `struct Frame {
  view_proj: mat4x4f,
  model: mat4x4f,
  light: vec3f,
  time: f32,
  resolution: vec2f,
}

@group(0) @binding(0)
var<uniform> frame: Frame;`;

const SCREEN = `const BG = vec4f(0.055, 0.06, 0.07, 1.0);

@vertex
fn vs_main(
  @location(0) position: vec3f,
) -> @builtin(position) vec4f {
  return vec4f(position, 1.0);
}`;

function module(...parts: string[]): string {
  return parts.join("\n\n") + "\n";
}

export const SHOW_TEXTURE = module(
  FRAME,
  `@group(2) @binding(0)
var result: texture_2d<f32>;`,
  SCREEN,
  `@fragment
fn fs_main(
  @builtin(position) at: vec4f,
) -> @location(0) vec4f {
  let res = frame.resolution;
  let side = min(res.x, res.y) * 0.92;
  let corner = (res - side) * 0.5;
  let uv = (at.xy - corner) / side;
  if (any(abs(uv - 0.5) >= vec2f(0.5))) {
    return BG;
  }
  let size = vec2f(textureDimensions(result));
  return textureLoad(result, vec2u(uv * size), 0);
}`,
);

export function showBars(bars: number, top: number, gap: number): string {
  return module(
    FRAME,
    `@group(2) @binding(1)
var<storage, read> drawn: array<u32>;

const BARS = ${bars}u;
const TOP = ${top.toFixed(1)};
const GAP = ${gap.toFixed(2)};`,
    SCREEN,
    `@fragment
fn fs_main(
  @builtin(position) at: vec4f,
) -> @location(0) vec4f {
  let screen = at.xy / frame.resolution;
  let uv = (screen - 0.08) / 0.84;
  if (any(abs(uv - 0.5) >= vec2f(0.5))) {
    return BG;
  }
  let slot = uv.x * f32(BARS);
  if (fract(slot) >= 1.0 - GAP) {
    return BG;
  }
  let height = f32(drawn[u32(slot)]) / TOP;
  if (1.0 - uv.y > height) {
    return vec4f(0.1, 0.11, 0.12, 1.0);
  }
  return vec4f(0.85, 0.76, 0.63, 1.0);
}`,
  );
}

export const SHOW_PARTICLES = module(
  `@group(2) @binding(1)
var<storage, read> drawn: array<Particle>;

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) corner: vec2f,
  @location(1) age: f32,
}`,
  `@vertex
fn vs_main(
  @location(0) corner: vec3f,
  @builtin(instance_index) instance: u32,
) -> VertexOut {
  let p = drawn[instance];
  let world = vec4f(p.position, 1.0);
  let center = frame.view_proj * world;
  let res = frame.resolution;
  let scale = vec2f(res.y / res.x, 1.0) * 0.07;
  let offset = corner.xy * scale;
  var out: VertexOut;
  out.clip = center + vec4f(offset, 0.0, 0.0);
  out.corner = corner.xy;
  out.age = p.age / LIFE;
  return out;
}`,
  `@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let d = dot(in.corner, in.corner);
  if (d > 1.0) {
    discard;
  }
  let young = vec3f(0.5, 0.75, 0.85);
  let old = vec3f(0.85, 0.76, 0.63);
  let color = mix(young, old, in.age);
  return vec4f(color * (1.0 - d) * 0.7, 1.0);
}`,
);

const OUTPUT = `@group(1) @binding(0) var output:
  texture_storage_2d<rgba8unorm, write>;`;

export const GRID = module(
  OUTPUT,
  `@compute @workgroup_size(8, 8)
fn paint(
  @builtin(global_invocation_id) id: vec3u,
  @builtin(local_invocation_id) local: vec3u,
  @builtin(workgroup_id) group: vec3u,
) {
  let size = textureDimensions(output);
  if (id.x >= size.x || id.y >= size.y) {
    return;
  }
  let dark = vec3f(0.36, 0.4, 0.44);
  let light = vec3f(0.85, 0.76, 0.63);
  let odd = (group.x + group.y) % 2u == 1u;
  let base = select(dark, light, odd);
  let ramp = f32(local.x + local.y) / 14.0;
  let shade = 0.6 + 0.4 * ramp;
  let color = vec4f(base * shade, 1.0);
  textureStore(output, id.xy, color);
}`,
);

export const PARTICLES = module(
  FRAME,
  `struct Particle {
  position: vec3f,
  age: f32,
  velocity: vec3f,
  time: f32,
}

@group(1) @binding(1) var<storage, read_write>
  particles: array<Particle>;

const LIFE = 2.4;
const GRAVITY = 2.6;
const FLOOR = -0.6;`,
  `fn random(seed: u32) -> f32 {
  var x = seed * 747796405u + 2891336453u;
  let shift = (x >> 28u) + 4u;
  x = ((x >> shift) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) / 4294967296.0;
}`,
  `@compute @workgroup_size(64)
fn update(
  @builtin(global_invocation_id) id: vec3u,
) {
  let i = id.x;
  if (i >= arrayLength(&particles)) {
    return;
  }
  var p = particles[i];
  let since = frame.time - p.time;
  let dt = clamp(since, 0.0, 0.05);
  p.time = frame.time;
  p.age += dt;
  if (p.age >= LIFE) {
    let tick = u32(frame.time * 60.0);
    let seed = i * 7919u + tick;
    let angle = random(seed) * 6.2832;
    let speed = 0.1 + 0.25 * random(seed + 1u);
    let up = 2.2 + 0.4 * random(seed + 2u);
    let side = vec2f(cos(angle), sin(angle));
    let spread = side * speed;
    p.position = vec3f(0.0, FLOOR, 0.0);
    p.velocity = vec3f(spread.x, up, spread.y);
    p.age -= LIFE;
  }
  p.velocity.y -= GRAVITY * dt;
  p.position += p.velocity * dt;
  if (p.position.y < FLOOR) {
    p.position.y = FLOOR;
    p.velocity *= vec3f(0.6, -0.4, 0.6);
  }
  particles[i] = p;
}`,
);

export const BLUR = module(
  `@group(0) @binding(1)
var image: texture_2d<f32>;
${OUTPUT}

const RADIUS = 5;
const SPAN = 2 * RADIUS + 1;
const TILE = 16 + 2 * RADIUS;

alias Row = array<vec4f, TILE>;
var<workgroup> tile: array<Row, TILE>;`,
  `@compute @workgroup_size(16, 16)
fn blur(
  @builtin(workgroup_id) group: vec3u,
  @builtin(local_invocation_id) local: vec3u,
  @builtin(local_invocation_index) index: u32,
) {
  let last = vec2i(textureDimensions(image)) - 1;
  let origin = vec2i(group.xy) * 16 - RADIUS;
  var i = i32(index);
  while (i < TILE * TILE) {
    let at = vec2i(i % TILE, i / TILE);
    let p = clamp(origin + at, vec2i(0), last);
    let texel = textureLoad(image, p, 0);
    tile[at.y][at.x] = texel;
    i += 256;
  }
  workgroupBarrier();
  let own = vec2i(local.xy);
  var sum = vec4f(0.0);
  for (var y = 0; y < SPAN; y++) {
    for (var x = 0; x < SPAN; x++) {
      sum += tile[own.y + y][own.x + x];
    }
  }
  let taps = f32(SPAN * SPAN);
  let texel = vec2i(group.xy) * 16 + own;
  textureStore(output, texel, sum / taps);
}`,
);

const TOTALS = `@group(1) @binding(1)
var<storage, read_write> totals: array<u32>;`;

const VALUES = `@group(0) @binding(3)
var<storage, read> values: array<u32>;`;

export const RACE = module(
  VALUES,
  TOTALS,
  `const LIMIT = 100u;

var<workgroup> count: u32;`,
  `@compute @workgroup_size(256)
fn tally(
  @builtin(global_invocation_id) id: vec3u,
  @builtin(workgroup_id) group: vec3u,
  @builtin(local_invocation_index) index: u32,
) {
  if (values[id.x] < LIMIT) {
    count = count + 1u;
  }
  workgroupBarrier();
  if (index == 0u) {
    totals[group.x] = count;
  }
}`,
);

export const ATOMIC = module(
  VALUES,
  TOTALS,
  `const LIMIT = 100u;

var<workgroup> count: atomic<u32>;`,
  `@compute @workgroup_size(256)
fn tally(
  @builtin(global_invocation_id) id: vec3u,
  @builtin(workgroup_id) group: vec3u,
  @builtin(local_invocation_index) index: u32,
) {
  if (values[id.x] < LIMIT) {
    atomicAdd(&count, 1u);
  }
  workgroupBarrier();
  if (index == 0u) {
    totals[group.x] = atomicLoad(&count);
  }
}`,
);

export const DIVERGE = module(
  OUTPUT,
  `const STEPS = 1500;

fn waves(p: vec2f) -> f32 {
  var sum = 0.0;
  for (var i = 1; i <= STEPS; i++) {
    sum += sin(p.x * f32(i) + p.y);
  }
  return sum / f32(STEPS);
}

fn rings(p: vec2f) -> f32 {
  var sum = 0.0;
  let r = length(p - 0.5);
  for (var i = 1; i <= STEPS; i++) {
    sum += cos(r * f32(i));
  }
  return sum / f32(STEPS);
}`,
  `@compute @workgroup_size(8, 8)
fn paint(
  @builtin(global_invocation_id) id: vec3u,
  @builtin(local_invocation_index) index: u32,
) {
  let size = textureDimensions(output);
  if (id.x >= size.x || id.y >= size.y) {
    return;
  }
  let uv = vec2f(id.xy) / vec2f(size);
  var color = vec3f(0.5, 0.75, 0.85);
  var shade = 0.0;
  if (index / 32u == 0u) {
    color = vec3f(0.85, 0.76, 0.63);
    shade = waves(uv);
  } else {
    shade = rings(uv);
  }
  let lit = color * (0.8 + 0.2 * shade);
  let texel = vec4f(lit, 1.0);
  textureStore(output, id.xy, texel);
}`,
);

export const REDUCE = module(
  VALUES,
  TOTALS,
  `var<workgroup> sums: array<u32, 256>;`,
  `@compute @workgroup_size(256)
fn reduce(
  @builtin(global_invocation_id) id: vec3u,
  @builtin(workgroup_id) group: vec3u,
  @builtin(local_invocation_index) index: u32,
) {
  sums[index] = values[id.x];
  workgroupBarrier();
  var stride = 128u;
  while (stride > 0u) {
    if (index < stride) {
      sums[index] += sums[index + stride];
    }
    workgroupBarrier();
    stride /= 2u;
  }
  if (index == 0u) {
    totals[group.x] = sums[0];
  }
}`,
);

export const SCAN = module(
  VALUES,
  TOTALS,
  `var<workgroup> sums: array<u32, 256>;`,
  `@compute @workgroup_size(256)
fn scan(
  @builtin(global_invocation_id) id: vec3u,
  @builtin(local_invocation_index) index: u32,
) {
  sums[index] = values[id.x];
  workgroupBarrier();
  var offset = 1u;
  while (offset < 256u) {
    var before = 0u;
    if (index >= offset) {
      before = sums[index - offset];
    }
    workgroupBarrier();
    sums[index] += before;
    workgroupBarrier();
    offset *= 2u;
  }
  totals[id.x] = sums[index];
}`,
);

export const INDIRECT = module(
  FRAME,
  `const OBJECTS = 1024u;

struct Work {
  groups: vec3u,
  visible: atomic<u32>,
  draw: vec4u,
  list: array<u32, OBJECTS>,
  tops: array<f32, OBJECTS>,
}

@group(1) @binding(1)
var<storage, read_write> work: Work;`,
  `fn random(seed: u32) -> f32 {
  var x = seed * 747796405u + 2891336453u;
  let shift = (x >> 28u) + 4u;
  x = ((x >> shift) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) / 4294967296.0;
}

fn place(i: u32) -> vec2f {
  let cell = vec2f(f32(i % 32u), f32(i / 32u));
  let jitter = vec2f(random(i * 2u), random(i * 2u + 1u));
  return cell - 16.0 + 0.2 + 0.6 * jitter;
}

fn to_view(p: vec2f) -> vec2f {
  let turn = 0.6 + frame.time * 0.5;
  let c = cos(turn);
  let s = sin(turn);
  return vec2f(p.x * c - p.y * s, p.x * s + p.y * c);
}

fn in_view(p: vec2f) -> bool {
  let v = to_view(p);
  return v.y > 1.0 && v.y < 14.0 && abs(v.x) < v.y * 0.75;
}`,
  `@compute @workgroup_size(64)
fn cull(
  @builtin(global_invocation_id) id: vec3u,
) {
  if (in_view(place(id.x))) {
    let slot = atomicAdd(&work.visible, 1u);
    work.list[slot] = id.x;
  }
}`,
  `@compute @workgroup_size(1)
fn prepare() {
  let count = atomicLoad(&work.visible);
  let groups = (count + 63u) / 64u;
  work.groups = vec3u(groups, 1u, 1u);
  work.draw = vec4u(6u, count, 0u, 0u);
}`,
  `@compute @workgroup_size(64)
fn grow(
  @builtin(global_invocation_id) id: vec3u,
) {
  let slot = id.x;
  if (slot >= atomicLoad(&work.visible)) {
    return;
  }
  let sway = f32(work.list[slot]) * 0.7;
  let top = 0.9 + 0.5 * sin(sway + frame.time);
  work.tops[slot] = top;
}`,
);

export const SHOW_OBJECTS = module(
  `struct Drawn {
  groups: vec3u,
  visible: u32,
  draw: vec4u,
  list: array<u32, OBJECTS>,
  tops: array<f32, OBJECTS>,
}

@group(2) @binding(1)
var<storage, read> drawn: Drawn;

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) shade: f32,
  @location(1) at: vec2f,
}`,
  `@vertex
fn vs_main(
  @location(0) corner: vec3f,
  @builtin(instance_index) slot: u32,
) -> VertexOut {
  let v = to_view(place(drawn.list[slot]));
  let top = (corner.y * 0.5 + 0.5) * drawn.tops[slot];
  let aspect = frame.resolution.x / frame.resolution.y;
  let x = (v.x + corner.x * 0.16) * 1.33;
  let y = (top - 1.8) * 1.33 * aspect + v.y * 0.6;
  var out: VertexOut;
  out.clip = vec4f(x, y, v.y * v.y / 16.0, v.y);
  out.shade = 1.0 - v.y / 18.0;
  out.at = corner.xy;
  return out;
}`,
  `@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let round = sqrt(1.0 - in.at.x * in.at.x);
  let rise = 0.25 + 0.75 * smoothstep(-1.0, 0.6, in.at.y);
  let base = vec3f(0.85, 0.76, 0.63);
  let lit = base * (0.35 + 0.65 * round);
  return vec4f(lit * in.shade * rise, 1.0);
}`,
);
