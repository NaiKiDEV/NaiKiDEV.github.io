export const PICTURES_CODE = `struct Picture {
  a: mat4x4f,
  b: mat4x4f,
  observer: mat4x4f,
  color: vec4f,
  back: vec4f,
  culled: vec4f,
  picked_ink: vec4f,
  light: vec4f,
  viewport: vec2f,
  t: f32,
  width: f32,
  slots: u32,
  position: u32,
  vertices: u32,
  origins: u32,
  first: f32,
  last: f32,
  grow: f32,
  picked: f32,
  cull: u32,
  nudge: f32,
  value: u32,
  scheme: u32,
}
@group(0) @binding(0) var<uniform> P: Picture;
@group(0) @binding(1) var<storage, read> stage: array<vec4f>;
@group(0) @binding(2) var<storage, read> mesh: array<f32>;
@group(0) @binding(3) var<storage, read> tints: array<vec4f>;

struct Mark {
  @builtin(position) clip: vec4f,
  @location(0) color: vec4f,
  @location(1) at: vec2f,
  @location(2) @interpolate(flat) half: vec2f,
  @location(3) @interpolate(flat) dash: f32,
}

fn clip_of(i: u32) -> vec4f {
  return stage[i * P.slots + P.position];
}

fn plot_in(m: mat4x4f, origin: u32, i: u32) -> vec3f {
  var at = clip_of(i);
  if (origin == 0u) {
    let base = (i % P.vertices) * 8u;
    at = vec4f(mesh[base], mesh[base + 1u], mesh[base + 2u], 1.0);
  }
  if (origin == 2u) {
    at = vec4f(at.x, at.y, at.w, 1.0);
  }
  let h = m * at;
  return h.xyz / h.w;
}

fn plot(i: u32) -> vec3f {
  let a = plot_in(P.a, P.origins & 3u, i);
  if (P.t <= 0.0) {
    return a;
  }
  return mix(a, plot_in(P.b, P.origins >> 2u, i), P.t);
}

fn seen(i: u32) -> vec4f {
  return P.observer * vec4f(plot(i), 1.0);
}

fn facing(triangle: u32) -> f32 {
  let a = clip_of(triangle * 3u);
  let b = clip_of(triangle * 3u + 1u);
  let c = clip_of(triangle * 3u + 2u);
  let u = b.xy / b.w - a.xy / a.w;
  let v = c.xy / c.w - a.xy / a.w;
  return u.x * v.y - u.y * v.x;
}

fn dropped(area: f32) -> bool {
  return (P.cull == 1u && area <= 0.0) || (P.cull == 2u && area >= 0.0);
}

fn nowhere() -> Mark {
  var m: Mark;
  m.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  return m;
}

fn disc(corner: u32, i: u32) -> Mark {
  if (f32(i) < P.first || f32(i) >= P.last) {
    return nowhere();
  }
  let sides = vec2f(f32(corner & 1u), f32((corner >> 1u) & 1u)) * 2.0 - 1.0;
  let at = seen(i);
  var m: Mark;
  let reach = P.width + 1.0;
  m.clip = vec4f(at.xy + sides * reach * 2.0 / P.viewport * at.w, at.z, at.w);
  m.color = P.color;
  m.at = sides * reach;
  m.half = vec2f(P.width, 0.0);
  m.dash = 0.0;
  return m;
}

fn disc_ink(m: Mark) -> vec4f {
  let a = clamp(m.half.x - length(m.at) + 0.5, 0.0, 1.0) * m.color.a;
  return vec4f(m.color.rgb * a, a);
}

@vertex
fn points_vs(@builtin(vertex_index) corner: u32, @builtin(instance_index) i: u32) -> Mark {
  return disc(corner, i);
}

@fragment
fn points_fs(m: Mark) -> @location(0) vec4f {
  return disc_ink(m);
}

@vertex
fn edges_vs(@builtin(vertex_index) corner: u32, @builtin(instance_index) i: u32) -> Mark {
  let triangle = i / 3u;
  if (f32(triangle) < P.first || f32(triangle) >= P.last) {
    return nowhere();
  }
  let area = facing(triangle);
  let out = dropped(area);
  var color = select(P.back, P.color, area > 0.0);
  if (out) {
    color = P.culled;
  }
  if (P.picked >= 0.0 && u32(P.picked) == triangle) {
    color = P.picked_ink;
  }
  if (color.a <= 0.0) {
    return nowhere();
  }
  let start = seen(triangle * 3u + i % 3u);
  let goal = seen(triangle * 3u + (i % 3u + 1u) % 3u);
  if (start.w <= 0.0 || goal.w <= 0.0) {
    return nowhere();
  }
  let a = start.xy / start.w * P.viewport * 0.5;
  let b = mix(a, goal.xy / goal.w * P.viewport * 0.5, P.grow);
  let along = b - a;
  let len = length(along);
  if (len < 0.01) {
    return nowhere();
  }
  let dir = along / len;
  let side = vec2f(-dir.y, dir.x);
  let u = f32(corner & 1u);
  let v = f32((corner >> 1u) & 1u) * 2.0 - 1.0;
  let reach = P.width * 0.5 + 1.0;
  let p = a + dir * (u * len) + side * v * reach;
  let z = mix(start.z / start.w, goal.z / goal.w, u) - P.nudge;
  var m: Mark;
  m.clip = vec4f(p / (P.viewport * 0.5), clamp(z, 0.0, 1.0), 1.0);
  m.color = color;
  m.at = vec2f(u * len, v * reach);
  m.half = vec2f(P.width * 0.5, 0.0);
  m.dash = select(0.0, 1.0, out);
  return m;
}

fn line_ink(m: Mark) -> vec4f {
  var a = clamp(m.half.x - abs(m.at.y) + 0.5, 0.0, 1.0) * m.color.a;
  if (m.dash > 0.5 && fract(m.at.x / (6.0 * m.half.x + 3.0)) > 0.5) {
    a = 0.0;
  }
  return vec4f(m.color.rgb * a, a);
}

@fragment
fn edges_fs(m: Mark) -> @location(0) vec4f {
  return line_ink(m);
}

struct Face {
  @builtin(position) clip: vec4f,
  @location(0) @interpolate(flat) color: vec4f,
}

@vertex
fn fill_vs(@builtin(vertex_index) i: u32) -> Face {
  let triangle = i / 3u;
  var f: Face;
  if (f32(triangle) < P.first || f32(triangle) >= P.last) {
    f.clip = vec4f(2.0, 2.0, 2.0, 1.0);
    return f;
  }
  let a = plot(triangle * 3u);
  let b = plot(triangle * 3u + 1u);
  let c = plot(triangle * 3u + 2u);
  let n = cross(b - a, c - a);
  let lit = abs(dot(n / max(length(n), 1e-9), P.light.xyz));
  var color = select(P.back, P.color, facing(triangle) > 0.0);
  if (P.scheme == 5u) {
    color = vec4f(stage[i * P.slots + P.value].rgb, P.color.a);
  }
  if (P.picked >= 0.0 && u32(P.picked) == triangle) {
    color = P.picked_ink;
  }
  f.clip = seen(i);
  f.color = vec4f(color.rgb * (P.light.w + (1.0 - P.light.w) * lit), color.a);
  return f;
}

@fragment
fn fill_fs(f: Face) -> @location(0) vec4f {
  return vec4f(f.color.rgb * f.color.a, f.color.a);
}

struct Blend {
  @builtin(position) clip: vec4f,
  @location(0) color: vec3f,
  @location(1) near: vec3f,
}

fn value_color(i: u32) -> vec3f {
  let v = stage[i * P.slots + P.value];
  if (P.scheme == 2u) {
    return tints[i % P.vertices].rgb * (0.4 + 0.6 * max(dot(normalize(v.xyz), P.light.xyz), 0.0));
  }
  if (P.scheme == 1u) {
    return vec3f(v.xy, 0.55) * 0.8 + 0.12;
  }
  if (P.scheme == 3u) {
    return P.color.rgb * v.x;
  }
  if (P.scheme == 4u) {
    return P.color.rgb * mix(1.0, 0.14, clamp((v.w - P.culled.x) / (P.culled.y - P.culled.x), 0.0, 1.0));
  }
  return v.xyz * 0.42 + 0.5;
}

@vertex
fn shade_vs(@builtin(vertex_index) i: u32) -> Blend {
  var b: Blend;
  let k = i % 3u;
  b.clip = seen(i);
  b.color = value_color(i);
  b.near = vec3f(f32(k == 0u), f32(k == 1u), f32(k == 2u));
  return b;
}

@fragment
fn shade_fs(b: Blend) -> @location(0) vec4f {
  let near = max(b.near.x, max(b.near.y, b.near.z));
  let a = select(0.0, P.color.a, near > 1.0 - P.grow * 0.68);
  if (a <= 0.0) {
    discard;
  }
  return vec4f(b.color * a, a);
}

@vertex
fn beads_vs(@builtin(vertex_index) corner: u32, @builtin(instance_index) i: u32) -> Mark {
  if (unseen(i)) {
    return nowhere();
  }
  var m = disc(corner, i);
  m.color = vec4f(value_color(i), P.color.a);
  return m;
}

@fragment
fn beads_fs(m: Mark) -> @location(0) vec4f {
  return disc_ink(m);
}

fn stroke(corner: u32, a: vec2f, b: vec2f, z: vec2f) -> Mark {
  let along = b - a;
  let len = max(length(along), 0.001);
  let dir = along / len;
  let side = vec2f(-dir.y, dir.x);
  let u = f32(corner & 1u);
  let v = f32((corner >> 1u) & 1u) * 2.0 - 1.0;
  let reach = P.width * 0.5 + 1.0;
  var m: Mark;
  m.clip = vec4f((a + dir * (u * len) + side * v * reach) / (P.viewport * 0.5), clamp(mix(z.x, z.y, u) - P.nudge, 0.0, 1.0), 1.0);
  m.color = P.color;
  m.at = vec2f(u * len, v * reach);
  m.half = vec2f(P.width * 0.5, 0.0);
  m.dash = 0.0;
  return m;
}

fn unseen(i: u32) -> bool {
  return f32(i) < P.first || f32(i) >= P.last || (P.cull > 0u && facing(i / 3u) <= 0.0);
}

@vertex
fn links_vs(@builtin(vertex_index) corner: u32, @builtin(instance_index) i: u32) -> Mark {
  if (unseen(i)) {
    return nowhere();
  }
  let start = plot_in(P.a, P.origins & 3u, i);
  let goal = plot_in(P.b, P.origins >> 2u, i);
  let a = start.xy * P.viewport * 0.5;
  return stroke(corner, a, mix(a, goal.xy * P.viewport * 0.5, P.grow), vec2f(start.z, goal.z));
}

@fragment
fn links_fs(m: Mark) -> @location(0) vec4f {
  return line_ink(m);
}

@vertex
fn hairs_vs(@builtin(vertex_index) corner: u32, @builtin(instance_index) i: u32) -> Mark {
  if (unseen(i) || tints[i % P.vertices].a <= 0.0) {
    return nowhere();
  }
  let base = (i % P.vertices) * 8u + 3u;
  let stored = (P.b * vec4f(mesh[base], mesh[base + 1u], mesh[base + 2u], 0.0)).xyz;
  let out = stage[i * P.slots + P.value].xyz;
  let dir = normalize(mix(normalize(stored), normalize(out), P.t)) * P.grow;
  let root = clip_of(i);
  let start = P.a * root;
  let goal = P.a * (root + P.observer * vec4f(dir, 0.0));
  let half = P.viewport * 0.5;
  return stroke(corner, start.xy / start.w * half, goal.xy / goal.w * half, vec2f(start.z / start.w, goal.z / goal.w));
}

@fragment
fn hairs_fs(m: Mark) -> @location(0) vec4f {
  return line_ink(m);
}

struct Tag {
  @builtin(position) clip: vec4f,
  @location(0) @interpolate(flat) id: u32,
}

@vertex
fn tag_vs(@builtin(vertex_index) i: u32, @builtin(instance_index) instance: u32) -> Tag {
  var t: Tag;
  let at = i + instance * P.vertices;
  t.clip = clip_of(at);
  t.id = at / 3u + 1u;
  return t;
}

@fragment
fn tag_fs(t: Tag, @builtin(front_facing) front: bool) -> @location(0) vec4u {
  return vec4u(t.id * 2u + select(0u, 1u, front), 0u, 0u, 0u);
}
`;
