import { cross, dot, sub, unit, type V3 } from "../shaders/matrix.ts";
import { EVENT, NONE, type TraceEvent } from "./events.ts";
import { panelImage, type SceneModel } from "./scene.ts";

export const EYE: V3 = [0, 2.6, 5.4];
export const TARGET: V3 = [0, 0.55, 0];
export const FOV = 0.9;
export const SUN: V3 = [0.6, 0.55, 0.6];
export const MAX_BOUNCES = 2;

export const FLAG_FORCE_OPAQUE = 1;
export const FLAG_FORCE_NON_OPAQUE = 2;
export const FLAG_FIRST_HIT = 4;
export const FLAG_SKIP_CLOSEST_HIT = 8;

export const CLOSEST_HIT = 1;
export const ANY_HIT = 2;
export const INTERSECTION = 3;
export const MISS = 4;
export const SHADOW_MISS = 5;

export const HIT_GROUPS: readonly (readonly [number, number, number])[] = [
  [CLOSEST_HIT, 0, 0],
  [0, 0, 0],
  [CLOSEST_HIT, ANY_HIT, 0],
  [0, ANY_HIT, 0],
  [CLOSEST_HIT, 0, INTERSECTION],
  [0, 0, INTERSECTION],
];
export const MISS_SHADERS: readonly number[] = [MISS, SHADOW_MISS];

const MATERIALS: readonly { color: V3; reflectance: number; scale: number }[] = [
  { color: [1, 1, 1], reflectance: 0, scale: 2.25 },
  { color: [0.86, 0.5, 0.32], reflectance: 0, scale: 0 },
  { color: [0.38, 0.62, 0.8], reflectance: 0, scale: 0 },
  { color: [0.84, 0.8, 0.72], reflectance: 0, scale: 0 },
  { color: [0.9, 0.93, 0.96], reflectance: 0.85, scale: 0 },
];

export interface Ray {
  readonly origin: V3;
  readonly tMin: number;
  readonly direction: V3;
  readonly tMax: number;
}

export interface Payload {
  color: V3;
  t: number;
  normal: V3;
  reflectance: number;
  missed: boolean;
}

interface Hit {
  t: number;
  sphere: boolean;
  instance: number;
  primitive: number;
  u: number;
  v: number;
  local: Ray;
}

export const along = (r: Ray, t: number): V3 => [r.origin[0] + r.direction[0] * t, r.origin[1] + r.direction[1] * t, r.origin[2] + r.direction[2] * t];

export function toObject(m: Float32Array, r: Ray): Ray {
  const o = r.origin;
  const d = r.direction;
  const row = (v: V3, w: number, k: number): number => m[k]! * v[0] + m[4 + k]! * v[1] + m[8 + k]! * v[2] + m[12 + k]! * w;
  return { origin: [row(o, 1, 0), row(o, 1, 1), row(o, 1, 2)], tMin: r.tMin, direction: [row(d, 0, 0), row(d, 0, 1), row(d, 0, 2)], tMax: r.tMax };
}

export function slab(lo: V3, hi: V3, r: Ray): [number, number] {
  let near = -Infinity;
  let far = Infinity;
  for (let k = 0; k < 3; k++) {
    const d = Math.abs(r.direction[k]!) < 1e-12 ? 1e-12 : r.direction[k]!;
    const a = (lo[k]! - r.origin[k]!) / d;
    const b = (hi[k]! - r.origin[k]!) / d;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return [near, far];
}

export function vertex(model: SceneModel, triangle: number, k: number): V3 {
  const f = new Float32Array(model.buffers.triangles, triangle * 96 + k * 16, 3);
  return [f[0]!, f[1]!, f[2]!];
}

let picture: ReturnType<typeof panelImage> | null = null;

function sample(u: number, v: number): [number, number, number, number] {
  picture ??= panelImage();
  const { width: w, height: h, pixels } = picture;
  const x = u * w - 0.5;
  const y = v * h - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (let k = 0; k < 4; k++) {
    const px = (((x0 + (k & 1)) % w) + w) % w;
    const py = (((y0 + (k >> 1)) % h) + h) % h;
    const weight = (k & 1 ? x - x0 : 1 - x + x0) * (k >> 1 ? y - y0 : 1 - y + y0);
    for (let c = 0; c < 4; c++) out[c]! += (weight * pixels[(py * w + px) * 4 + c]!) / 255;
  }
  return out;
}

export function alphaAt(local: V3): number {
  return sample(local[0] * 0.5 + 0.5, local[2] * 0.5 + 0.5)[3];
}

export class Tracer {
  readonly model: SceneModel;
  log: TraceEvent[] | null = null;
  private readonly triangles: Float32Array;

  constructor(model: SceneModel) {
    this.model = model;
    this.triangles = new Float32Array(model.buffers.triangles);
  }

  private note(kind: number, a: number, b: number, c: number, x = 0, y = 0, z = 0, w = 0): void {
    this.log?.push({ kind, a, b, c, v: [x, y, z, w] });
  }

  private at(primitive: number, k: number): V3 {
    const i = primitive * 24 + k * 4;
    return [this.triangles[i]!, this.triangles[i + 1]!, this.triangles[i + 2]!];
  }

  trace(flags: number, mask: number, contribution: number, multiplier: number, miss: number, ray: Ray, payload: Payload): void {
    const { nodes, instances, blases } = this.model;
    this.note(EVENT.start, flags, mask, contribution | (multiplier << 8) | (miss << 16), ...ray.origin, ray.tMin);
    this.note(EVENT.direction, 0, 0, 0, ...ray.direction, ray.tMax);
    let limit = ray.tMax;
    let best: Hit | null = null;
    let ended = false;

    const consider = (hit: Hit, opaque: boolean, group: readonly number[]): boolean => {
      if (!opaque && group[1] === ANY_HIT) {
        const accepted = alphaAt(along(hit.local, hit.t)) >= 0.5;
        this.note(EVENT.call, ANY_HIT | (Number(accepted) << 8), hit.instance, hit.primitive, hit.t);
        if (!accepted) return false;
      }
      best = hit;
      limit = hit.t;
      this.note(EVENT.accept, hit.instance, hit.primitive, 0, hit.t);
      if (flags & FLAG_FIRST_HIT) ended = true;
      return true;
    };

    const enters = (index: number, r: Ray, instance: number): boolean => {
      const n = nodes[index]!;
      const [near, far] = slab(n.lo, n.hi, r);
      const hit = Math.max(near, r.tMin) <= Math.min(far, limit);
      this.note(EVENT.box, index, instance, Number(hit));
      return hit;
    };

    const instanceHit = (index: number): void => {
      const inst = instances[index]!;
      const blas = blases[inst.blas]!;
      const local = toObject(inst.worldToObject, ray);
      const group = HIT_GROUPS[contribution + inst.hitGroupOffset] ?? [0, 0, 0];
      let opaque = blas.opaque;
      if (flags & FLAG_FORCE_OPAQUE) opaque = true;
      if (flags & FLAG_FORCE_NON_OPAQUE) opaque = false;
      const report = (primitive: number, t: number): boolean => {
        const inside = t >= local.tMin && t <= limit;
        this.note(EVENT.report, index, primitive, Number(inside), t);
        return inside && consider({ t, sphere: true, instance: index, primitive, u: 0, v: 0, local }, opaque, group);
      };
      const stack = [blas.root];
      while (stack.length && !ended) {
        const at = stack.pop()!;
        const n = nodes[at]!;
        if (!enters(at, local, index)) continue;
        if (n.count === 0) {
          stack.push(n.first + 1, n.first);
          continue;
        }
        for (let i = 0; i < n.count && !ended; i++) {
          const primitive = n.first + i;
          if (blas.kind === "boxes") {
            if (group[2] !== INTERSECTION) continue;
            this.note(EVENT.call, INTERSECTION, index, primitive);
            const a = dot(local.direction, local.direction);
            const b = dot(local.origin, local.direction);
            const d = b * b - a * (dot(local.origin, local.origin) - 1);
            if (d >= 0 && !report(primitive, (-b - Math.sqrt(d)) / a)) report(primitive, (-b + Math.sqrt(d)) / a);
            continue;
          }
          const base = blas.firstTriangle + primitive;
          const a = this.at(base, 0);
          const e1 = sub(this.at(base, 1), a);
          const e2 = sub(this.at(base, 2), a);
          const p = cross(local.direction, e2);
          const det = dot(e1, p);
          const s = sub(local.origin, a);
          const q = cross(s, e1);
          const u = dot(s, p) / det;
          const v = dot(local.direction, q) / det;
          const t = dot(e2, q) / det;
          const inside = det !== 0 && u >= 0 && v >= 0 && u + v <= 1 && t >= local.tMin && t < limit;
          this.note(EVENT.triangle, index, primitive, Number(inside), t, u, v);
          if (inside) consider({ t, sphere: false, instance: index, primitive, u, v, local }, opaque, group);
        }
      }
    };

    const stack = [0];
    while (stack.length && !ended) {
      const at = stack.pop()!;
      const n = nodes[at]!;
      if (!enters(at, ray, NONE)) continue;
      if (n.count === 0) stack.push(n.first + 1, n.first);
      else if (instances[n.first]!.mask & mask) instanceHit(n.first);
    }

    const hit = best as Hit | null;
    if (hit) {
      const group = HIT_GROUPS[contribution + instances[hit.instance]!.hitGroupOffset];
      if (!(flags & FLAG_SKIP_CLOSEST_HIT) && group?.[0] === CLOSEST_HIT) {
        this.note(EVENT.call, CLOSEST_HIT, hit.instance, hit.primitive, hit.t);
        this.shade(hit, ray, payload);
      }
    } else {
      this.note(EVENT.call, MISS_SHADERS[miss] ?? 0, NONE, miss);
      if (miss === 0) {
        const height = Math.sqrt(Math.min(1, Math.max(0, unit(ray.direction)[1])));
        payload.color = [0.3 + (0.11 - 0.3) * height, 0.33 + (0.14 - 0.33) * height, 0.37 + (0.19 - 0.37) * height];
      }
      payload.missed = true;
    }
    this.note(EVENT.payload, Number(payload.missed), 0, 0, ...payload.color, payload.t);
    this.note(EVENT.surface, 0, 0, 0, ...payload.normal, payload.reflectance);
    this.note(EVENT.end, Number(hit !== null), hit?.instance ?? 0, hit?.primitive ?? 0, limit, contribution + (instances[hit?.instance ?? 0]?.hitGroupOffset ?? 0), hit?.u ?? 0, hit?.v ?? 0);
  }

  private shade(hit: Hit, ray: Ray, payload: Payload): void {
    const inst = this.model.instances[hit.instance]!;
    const local = along(hit.local, hit.t);
    let n = local;
    if (!hit.sphere) {
      const base = this.model.blases[inst.blas]!.firstTriangle + hit.primitive;
      const [a, b, c] = [this.at(base, 3), this.at(base, 4), this.at(base, 5)];
      const w = 1 - hit.u - hit.v;
      n = [0, 1, 2].map((k) => a[k]! * w + b[k]! * hit.u + c[k]! * hit.v) as V3;
    }
    const m = inst.objectToWorld;
    n = unit([0, 1, 2].map((k) => m[k]! * n[0] + m[4 + k]! * n[1] + m[8 + k]! * n[2]) as V3);
    if (dot(n, ray.direction) > 0) n = [-n[0], -n[1], -n[2]];
    const material = MATERIALS[hit.instance]!;
    const texel = material.scale ? sample(local[0] * material.scale + 0.5, local[2] * material.scale + 0.5) : [1, 1, 1];
    payload.color = material.color.map((c, k) => c * texel[k]!) as V3;
    payload.t = hit.t;
    payload.normal = n;
    payload.reflectance = material.reflectance;
  }
}

export function cameraRay(x: number, y: number, size: readonly [number, number], time: number): Ray {
  const turn = time * 0.2;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const eye: V3 = [EYE[0] * c + EYE[2] * s, EYE[1], EYE[2] * c - EYE[0] * s];
  const forward = unit(sub(TARGET, eye));
  const right = unit(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const h = Math.tan(FOV / 2);
  const nx = (((x + 0.5) / size[0]) * 2 - 1) * h;
  const ny = (((y + 0.5) / size[1]) * 2 - 1) * h;
  return { origin: eye, tMin: 0, direction: unit([0, 1, 2].map((k) => forward[k]! + right[k]! * nx - up[k]! * ny) as V3), tMax: 100 };
}

export const emptyPayload = (): Payload => ({ color: [0, 0, 0], t: 0, normal: [0, 0, 0], reflectance: 0, missed: false });

export function launch(tracer: Tracer, x: number, y: number, size: readonly [number, number], time: number): V3 {
  let ray = cameraRay(x, y, size, time);
  const sun = unit(SUN);
  const color: V3 = [0, 0, 0];
  const weight: V3 = [1, 1, 1];
  for (let bounce = 0; bounce <= MAX_BOUNCES; bounce++) {
    const p = emptyPayload();
    tracer.trace(0, 0xff, 0, 2, 0, ray, p);
    if (p.missed) {
      for (let k = 0; k < 3; k++) color[k]! += weight[k]! * p.color[k]!;
      break;
    }
    const hit = along(ray, p.t);
    const point: V3 = [hit[0] + p.normal[0] * 0.001, hit[1] + p.normal[1] * 0.001, hit[2] + p.normal[2] * 0.001];
    const shadow = emptyPayload();
    tracer.trace(FLAG_FIRST_HIT | FLAG_SKIP_CLOSEST_HIT, 0xff, 1, 2, 1, { origin: point, tMin: 0.001, direction: sun, tMax: 100 }, shadow);
    const lit = shadow.missed ? Math.max(0, dot(p.normal, sun)) : 0;
    for (let k = 0; k < 3; k++) {
      color[k]! += weight[k]! * (1 - p.reflectance) * p.color[k]! * (0.3 + 0.7 * lit);
      weight[k]! *= p.reflectance * p.color[k]!;
    }
    if (p.reflectance === 0) break;
    const facing = 2 * dot(ray.direction, p.normal);
    ray = { origin: point, tMin: 0.001, direction: [0, 1, 2].map((k) => ray.direction[k]! - facing * p.normal[k]!) as V3, tMax: 100 };
  }
  return color;
}
