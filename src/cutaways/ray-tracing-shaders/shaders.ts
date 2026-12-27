export const RAYGEN = `struct Payload {
  color: vec3f,
  t: f32,
  normal: vec3f,
  reflectance: f32,
  missed: bool,
}

const SHADING_RAY = 0u;
const SHADOW_RAY = 1u;
const RAY_TYPES = 2u;
const SKY_MISS = 0u;
const SHADOW_MISS = 1u;
const MAX_BOUNCES = 2u;

const EYE = vec3f(0.0, 2.6, 5.4);
const TARGET = vec3f(0.0, 0.55, 0.0);
const FOV = 0.9;
const SUN = vec3f(0.6, 0.55, 0.6);

fn ray_gen(launch_id: vec2u, launch_size: vec2u) {
  let turn = frame.time * 0.2;
  let eye = vec3f(EYE.x * cos(turn) + EYE.z * sin(turn), EYE.y, EYE.z * cos(turn) - EYE.x * sin(turn));
  let forward = normalize(TARGET - eye);
  let right = normalize(cross(forward, vec3f(0.0, 1.0, 0.0)));
  let up = cross(right, forward);
  let ndc = (vec2f(launch_id) + 0.5) / vec2f(launch_size) * 2.0 - 1.0;
  let aspect = frame.resolution.x / frame.resolution.y;
  let h = tan(FOV * 0.5);
  var ray = Ray(eye, 0.0, normalize(forward + right * ndc.x * h - up * ndc.y * h / aspect), 100.0);
  let sun = normalize(SUN);
  var color = vec3f(0.0);
  var weight = vec3f(1.0);
  for (var bounce = 0u; bounce <= MAX_BOUNCES; bounce++) {
    var payload: Payload;
    trace_ray(RAY_FLAG_NONE, 0xffu, SHADING_RAY, RAY_TYPES, SKY_MISS, ray, &payload);
    if (payload.missed) {
      color += weight * payload.color;
      break;
    }
    let point = ray.origin + ray.direction * payload.t + payload.normal * 0.001;
    var shadow: Payload;
    let flags = RAY_FLAG_ACCEPT_FIRST_HIT_AND_END_SEARCH | RAY_FLAG_SKIP_CLOSEST_HIT_SHADER;
    trace_ray(flags, 0xffu, SHADOW_RAY, RAY_TYPES, SHADOW_MISS, Ray(point, 0.001, sun, 100.0), &shadow);
    let lit = select(0.0, max(dot(payload.normal, sun), 0.0), shadow.missed);
    color += weight * (1.0 - payload.reflectance) * payload.color * (0.3 + 0.7 * lit);
    weight *= payload.reflectance * payload.color;
    if (payload.reflectance == 0.0) {
      break;
    }
    ray = Ray(point, 0.001, reflect(ray.direction, payload.normal), 100.0);
  }
  textureStore(render_target, launch_id, vec4f(color, 1.0));
}
`;

export const HIT = `const HIT_KIND_SPHERE = 1u;

struct Material {
  color: vec3f,
  reflectance: f32,
  texture_scale: f32,
}

const MATERIALS = array<Material, 5>(
  Material(vec3f(1.0, 1.0, 1.0), 0.0, 2.25),
  Material(vec3f(0.86, 0.5, 0.32), 0.0, 0.0),
  Material(vec3f(0.38, 0.62, 0.8), 0.0, 0.0),
  Material(vec3f(0.84, 0.8, 0.72), 0.0, 0.0),
  Material(vec3f(0.9, 0.93, 0.96), 0.85, 0.0),
);

fn intersection(ray: Ray) {
  let a = dot(ray.direction, ray.direction);
  let b = dot(ray.origin, ray.direction);
  let c = dot(ray.origin, ray.origin) - 1.0;
  let d = b * b - a * c;
  if (d < 0.0) {
    return;
  }
  let near = (-b - sqrt(d)) / a;
  let far = (-b + sqrt(d)) / a;
  if (!report_hit(near, HIT_KIND_SPHERE)) {
    report_hit(far, HIT_KIND_SPHERE);
  }
}

fn any_hit(payload: ptr<function, Payload>, hit: Hit) -> u32 {
  let local = hit.object_ray.origin + hit.object_ray.direction * hit.t;
  let alpha = textureSampleLevel(image, image_sampler, local.xz * 0.5 + 0.5, 0.0).a;
  if (alpha < 0.5) {
    return IGNORE_HIT;
  }
  return ACCEPT_HIT;
}

fn closest_hit(payload: ptr<function, Payload>, hit: Hit) {
  let local = hit.object_ray.origin + hit.object_ray.direction * hit.t;
  var normal = local;
  if (hit.kind != HIT_KIND_SPHERE) {
    let tri = hit_triangle(hit);
    let w = vec3f(1.0 - hit.barycentrics.x - hit.barycentrics.y, hit.barycentrics);
    normal = tri.na * w.x + tri.nb * w.y + tri.nc * w.z;
  }
  normal = normalize((instances[hit.instance].object_to_world * vec4f(normal, 0.0)).xyz);
  if (dot(normal, hit.ray.direction) > 0.0) {
    normal = -normal;
  }
  let material = MATERIALS[hit.instance];
  var color = material.color;
  if (material.texture_scale > 0.0) {
    color *= textureSampleLevel(image, image_sampler, local.xz * material.texture_scale + 0.5, 0.0).rgb;
  }
  (*payload).color = color;
  (*payload).t = hit.t;
  (*payload).normal = normal;
  (*payload).reflectance = material.reflectance;
}
`;

export const MISS = `fn miss(payload: ptr<function, Payload>, ray: Ray) {
  let height = clamp(normalize(ray.direction).y, 0.0, 1.0);
  (*payload).color = mix(vec3f(0.3, 0.33, 0.37), vec3f(0.11, 0.14, 0.19), sqrt(height));
  (*payload).missed = true;
}

fn shadow_miss(payload: ptr<function, Payload>, ray: Ray) {
  (*payload).missed = true;
}
`;

const TRAVERSAL_TEMPLATE = `struct Frame {
  view_proj: mat4x4f,
  model: mat4x4f,
  light: vec3f,
  time: f32,
  resolution: vec2f,
}

struct Ray {
  origin: vec3f,
  t_min: f32,
  direction: vec3f,
  t_max: f32,
}

struct Hit {
  t: f32,
  kind: u32,
  instance: u32,
  primitive: u32,
  barycentrics: vec2f,
  ray: Ray,
  object_ray: Ray,
}

struct Node {
  lo: vec3f,
  first: u32,
  hi: vec3f,
  count: u32,
}

struct Triangle {
  a: vec3f,
  b: vec3f,
  c: vec3f,
  na: vec3f,
  nb: vec3f,
  nc: vec3f,
}

struct Blas {
  root: u32,
  first_triangle: u32,
  kind: u32,
  flags: u32,
}

struct Instance {
  object_to_world: mat4x4f,
  world_to_object: mat4x4f,
  blas: u32,
  mask: u32,
  hit_group_offset: u32,
}

struct HitGroup {
  closest_hit: u32,
  any_hit: u32,
  intersection: u32,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var image: texture_2d<f32>;
@group(0) @binding(2) var image_sampler: sampler;
@group(0) @binding(3) var<storage, read> nodes: array<Node>;
@group(0) @binding(4) var<storage, read> triangles: array<Triangle>;
@group(0) @binding(5) var<storage, read> blases: array<Blas>;
@group(0) @binding(6) var<storage, read> instances: array<Instance>;
@group(1) @binding(0) var render_target: texture_storage_2d<rgba8unorm, write>;
@group(2) @binding(0) var traced: texture_2d<f32>;

const RAY_FLAG_NONE = 0x00u;
const RAY_FLAG_FORCE_OPAQUE = 0x01u;
const RAY_FLAG_FORCE_NON_OPAQUE = 0x02u;
const RAY_FLAG_ACCEPT_FIRST_HIT_AND_END_SEARCH = 0x04u;
const RAY_FLAG_SKIP_CLOSEST_HIT_SHADER = 0x08u;

const GEOMETRY_TRIANGLES = 0u;
const GEOMETRY_OPAQUE = 1u;
const HIT_KIND_TRIANGLE = 254u;

const IGNORE_HIT = 0u;
const ACCEPT_HIT = 1u;
const ACCEPT_HIT_AND_END_SEARCH = 2u;

const NO_SHADER = 0u;
const CLOSEST_HIT_SHADER = 1u;
const ANY_HIT_SHADER = 2u;
const INTERSECTION_SHADER = 3u;
const MISS_SHADER = 4u;
const SHADOW_MISS_SHADER = 5u;

const HIT_GROUPS = array<HitGroup, 6>(
  HitGroup(CLOSEST_HIT_SHADER, NO_SHADER, NO_SHADER),
  HitGroup(NO_SHADER, NO_SHADER, NO_SHADER),
  HitGroup(CLOSEST_HIT_SHADER, ANY_HIT_SHADER, NO_SHADER),
  HitGroup(NO_SHADER, ANY_HIT_SHADER, NO_SHADER),
  HitGroup(CLOSEST_HIT_SHADER, NO_SHADER, INTERSECTION_SHADER),
  HitGroup(NO_SHADER, NO_SHADER, INTERSECTION_SHADER),
);

const MISS_SHADERS = array<u32, 2>(MISS_SHADER, SHADOW_MISS_SHADER);

var<private> trace_flags: u32;
var<private> trace_payload: Payload;
var<private> committed: Hit;
var<private> has_hit: bool;
var<private> search_ended: bool;
var<private> candidate: Hit;
var<private> candidate_group: HitGroup;
var<private> candidate_opaque: bool;

fn hit_group_index(instance: u32, ray_contribution: u32, geometry_multiplier: u32) -> u32 {
  let geometry_index = 0u;
  return ray_contribution + geometry_multiplier * geometry_index + instances[instance].hit_group_offset;
}

fn hit_triangle(hit: Hit) -> Triangle {
  let blas = blases[instances[hit.instance].blas];
  return triangles[blas.first_triangle + hit.primitive];
}

fn hits_box(node: Node, ray: Ray, t_max: f32) -> bool {
  let inverse = 1.0 / select(ray.direction, vec3f(1e-12), abs(ray.direction) < vec3f(1e-12));
  let t0 = (node.lo - ray.origin) * inverse;
  let t1 = (node.hi - ray.origin) * inverse;
  let near = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z));
  let far = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z));
  return max(near, ray.t_min) <= min(far, t_max);
}

fn consider(hit: Hit) -> bool {
  if (!candidate_opaque && candidate_group.any_hit == ANY_HIT_SHADER) {
    var payload = trace_payload;
    let decision = any_hit(&payload, hit);
    trace_payload = payload;
@@    probe_event(5u, ANY_HIT_SHADER | (decision << 8u), hit.instance, hit.primitive, vec4f(hit.t, 0.0, 0.0, 0.0));
    if (decision == IGNORE_HIT) {
      return false;
    }
    if (decision == ACCEPT_HIT_AND_END_SEARCH) {
      search_ended = true;
    }
  }
  committed = hit;
  has_hit = true;
@@    probe_event(6u, hit.instance, hit.primitive, 0u, vec4f(hit.t, 0.0, 0.0, 0.0));
  if ((trace_flags & RAY_FLAG_ACCEPT_FIRST_HIT_AND_END_SEARCH) != 0u) {
    search_ended = true;
  }
  return true;
}

fn report_hit(t: f32, hit_kind: u32) -> bool {
@@  probe_event(8u, candidate.instance, candidate.primitive, u32(t >= candidate.object_ray.t_min && t <= committed.t), vec4f(t, 0.0, 0.0, 0.0));
  if (t < candidate.object_ray.t_min || t > committed.t) {
    return false;
  }
  var hit = candidate;
  hit.t = t;
  hit.kind = hit_kind;
  return consider(hit);
}

fn test_triangle(tri: Triangle, ray: Ray) {
  let e1 = tri.b - tri.a;
  let e2 = tri.c - tri.a;
  let p = cross(ray.direction, e2);
  let det = dot(e1, p);
  let s = ray.origin - tri.a;
  let q = cross(s, e1);
  let u = dot(s, p) / det;
  let v = dot(ray.direction, q) / det;
  let t = dot(e2, q) / det;
  let inside = det != 0.0 && u >= 0.0 && v >= 0.0 && u + v <= 1.0;
@@  probe_event(4u, candidate.instance, candidate.primitive, u32(inside && t >= ray.t_min && t < committed.t), vec4f(t, u, v, 0.0));
  if (!inside || t < ray.t_min || t >= committed.t) {
    return;
  }
  var hit = candidate;
  hit.t = t;
  hit.kind = HIT_KIND_TRIANGLE;
  hit.barycentrics = vec2f(u, v);
  consider(hit);
}

fn traverse_instance(index: u32, ray: Ray, ray_contribution: u32, geometry_multiplier: u32) {
  let instance = instances[index];
  let blas = blases[instance.blas];
  let object_ray = Ray(
    (instance.world_to_object * vec4f(ray.origin, 1.0)).xyz,
    ray.t_min,
    (instance.world_to_object * vec4f(ray.direction, 0.0)).xyz,
    ray.t_max,
  );
  candidate = Hit(0.0, 0u, index, 0u, vec2f(0.0), ray, object_ray);
  candidate_group = HIT_GROUPS[hit_group_index(index, ray_contribution, geometry_multiplier)];
  candidate_opaque = (blas.flags & GEOMETRY_OPAQUE) != 0u;
  if ((trace_flags & RAY_FLAG_FORCE_OPAQUE) != 0u) {
    candidate_opaque = true;
  }
  if ((trace_flags & RAY_FLAG_FORCE_NON_OPAQUE) != 0u) {
    candidate_opaque = false;
  }
  var stack: array<u32, 24>;
  var depth = 1u;
  stack[0] = blas.root;
  while (depth > 0u && !search_ended) {
    depth -= 1u;
    let node_index = stack[depth];
    let node = nodes[node_index];
    let entered = hits_box(node, object_ray, committed.t);
@@    probe_event(3u, node_index, index, u32(entered), vec4f(0.0));
    if (!entered) {
      continue;
    }
    if (node.count == 0u) {
      stack[depth] = node.first + 1u;
      stack[depth + 1u] = node.first;
      depth += 2u;
      continue;
    }
    for (var i = 0u; i < node.count && !search_ended; i++) {
      candidate.primitive = node.first + i;
      if (blas.kind == GEOMETRY_TRIANGLES) {
        test_triangle(triangles[blas.first_triangle + candidate.primitive], object_ray);
      } else if (candidate_group.intersection == INTERSECTION_SHADER) {
@@        probe_event(5u, INTERSECTION_SHADER, index, candidate.primitive, vec4f(0.0));
        intersection(object_ray);
      }
    }
  }
}

fn call_miss(shader: u32, payload: ptr<function, Payload>, ray: Ray) {
  switch (shader) {
    case MISS_SHADER: {
      miss(payload, ray);
    }
    case SHADOW_MISS_SHADER: {
      shadow_miss(payload, ray);
    }
    default: {
    }
  }
}

fn trace_ray(flags: u32, mask: u32, ray_contribution: u32, geometry_multiplier: u32, miss_index: u32, ray: Ray, payload: ptr<function, Payload>) {
@@  probe_event(1u, flags, mask, ray_contribution | (geometry_multiplier << 8u) | (miss_index << 16u), vec4f(ray.origin, ray.t_min));
@@  probe_event(2u, 0u, 0u, 0u, vec4f(ray.direction, ray.t_max));
  trace_flags = flags;
  trace_payload = *payload;
  committed = Hit(ray.t_max, 0u, 0u, 0u, vec2f(0.0), ray, ray);
  has_hit = false;
  search_ended = false;
  var stack: array<u32, 16>;
  var depth = 1u;
  stack[0] = 0u;
  while (depth > 0u && !search_ended) {
    depth -= 1u;
    let node_index = stack[depth];
    let node = nodes[node_index];
    let entered = hits_box(node, ray, committed.t);
@@    probe_event(3u, node_index, 0xffffffffu, u32(entered), vec4f(0.0));
    if (!entered) {
      continue;
    }
    if (node.count == 0u) {
      stack[depth] = node.first + 1u;
      stack[depth + 1u] = node.first;
      depth += 2u;
      continue;
    }
    if ((instances[node.first].mask & mask) != 0u) {
      traverse_instance(node.first, ray, ray_contribution, geometry_multiplier);
    }
  }
  *payload = trace_payload;
  if (has_hit) {
    let group = HIT_GROUPS[hit_group_index(committed.instance, ray_contribution, geometry_multiplier)];
    if ((flags & RAY_FLAG_SKIP_CLOSEST_HIT_SHADER) == 0u && group.closest_hit == CLOSEST_HIT_SHADER) {
@@      probe_event(5u, CLOSEST_HIT_SHADER, committed.instance, committed.primitive, vec4f(committed.t, 0.0, 0.0, 0.0));
      closest_hit(payload, committed);
    }
  } else {
@@    probe_event(5u, MISS_SHADERS[miss_index], 0xffffffffu, miss_index, vec4f(0.0));
    call_miss(MISS_SHADERS[miss_index], payload, ray);
  }
@P  probe_event(9u, u32((*payload).missed), 0u, 0u, vec4f((*payload).color, (*payload).t));
@P  probe_event(10u, 0u, 0u, 0u, vec4f((*payload).normal, (*payload).reflectance));
@@  probe_event(7u, u32(has_hit), committed.instance, committed.primitive, vec4f(committed.t, f32(hit_group_index(committed.instance, ray_contribution, geometry_multiplier)), committed.barycentrics));
}

@compute @workgroup_size(8, 8)
fn launch(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(render_target);
  if (id.x >= size.x || id.y >= size.y) {
    return;
  }
  ray_gen(id.xy, size);
}

@vertex
fn present_vertex(@location(0) position: vec3f) -> @builtin(position) vec4f {
  return vec4f(position.xy, 0.0, 1.0);
}

@fragment
fn present_fragment(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
  let size = textureDimensions(traced);
  let texel = vec2u(pixel.xy / frame.resolution * vec2f(size));
  return textureLoad(traced, min(texel, size - 1u), 0);
}
`;

const PROBE_ENTRY = `
struct ProbeEvent {
  kind: u32,
  a: u32,
  b: u32,
  c: u32,
  v: vec4f,
}

struct ProbeLog {
  launch: vec2u,
  count: u32,
  capacity: u32,
  events: array<ProbeEvent>,
}

@group(3) @binding(0) var<storage, read_write> probe_log: ProbeLog;

fn probe_event(kind: u32, a: u32, b: u32, c: u32, v: vec4f) {
  let i = probe_log.count;
  if (i < probe_log.capacity) {
    probe_log.events[i] = ProbeEvent(kind, a, b, c, v);
  }
  probe_log.count = i + 1u;
}

@compute @workgroup_size(1)
fn probe_main() {
  ray_gen(probe_log.launch, textureDimensions(render_target));
}
`;

const SURVEY_ENTRY = `
struct ProbeCount {
  work: u32,
  reach: f32,
}

@group(3) @binding(0) var<storage, read_write> probe_counts: array<ProbeCount>;

var<private> probe_boxes: u32;
var<private> probe_tests: u32;
var<private> probe_calls: u32;
var<private> probe_reach: f32;
var<private> probe_traced: bool;

fn probe_event(kind: u32, a: u32, b: u32, c: u32, v: vec4f) {
  if (kind == 3u) {
    probe_boxes++;
  } else if (kind == 4u) {
    probe_tests++;
  } else if (kind == 5u) {
    probe_calls++;
  } else if (kind == 7u && !probe_traced) {
    probe_traced = true;
    probe_reach = select(-1.0, v.x, a == 1u);
  }
}

@compute @workgroup_size(8, 8)
fn probe_main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(render_target);
  if (id.x >= size.x || id.y >= size.y) {
    return;
  }
  ray_gen(id.xy, size);
  probe_counts[id.y * size.x + id.x] = ProbeCount(probe_boxes | (probe_tests << 11u) | (probe_calls << 22u), probe_reach);
}
`;

const EVENTS = "@@";
const PAYLOADS = "@P";

function keep(...marks: string[]): string {
  return TRAVERSAL_TEMPLATE.split("\n")
    .flatMap((line) => (/^@[@P]/.test(line) ? (marks.includes(line.slice(0, 2)) ? [line.slice(2)] : []) : [line]))
    .join("\n");
}

export const TRAVERSAL = keep();

export function probeTraversal(payloads: boolean): string {
  return keep(EVENTS, ...(payloads ? [PAYLOADS] : [])) + PROBE_ENTRY;
}

export function surveyTraversal(): string {
  return keep(EVENTS) + SURVEY_ENTRY;
}

export const FILES = [
  { id: "raygen", label: "raygen.wgsl", code: RAYGEN },
  { id: "hit", label: "hit.wgsl", code: HIT },
  { id: "miss", label: "miss.wgsl", code: MISS },
  { id: "traversal", label: "traversal.wgsl", code: TRAVERSAL, locked: true },
];
