import { cross, dot, sub, unit, type V3 } from "../shaders/matrix.ts";
import { EVENT, NONE, type TraceEvent } from "./events.ts";
import type { SceneModel } from "./scene.ts";
import { ANY_HIT, SUN, slab, toObject, type Payload, type Ray } from "./walk.ts";

export type StepKind = "start" | "box" | "triangle" | "call" | "report" | "accept" | "end";
export type Role = "camera" | "shadow" | "reflection" | "shading";

export interface Step {
  readonly index: number;
  readonly ray: number;
  readonly kind: StepKind;
  readonly node: number;
  readonly instance: number;
  readonly primitive: number;
  readonly hit: boolean;
  readonly t: number;
  readonly shader: number;
  readonly accepted: boolean;
  readonly limit: number;
}

export interface End {
  readonly hit: boolean;
  readonly instance: number;
  readonly primitive: number;
  readonly t: number;
  readonly group: number;
  readonly u: number;
  readonly v: number;
}

export interface TracedRay extends Ray {
  readonly index: number;
  readonly role: Role;
  readonly flags: number;
  readonly mask: number;
  readonly contribution: number;
  readonly multiplier: number;
  readonly miss: number;
  readonly first: number;
  last: number;
  end: End | null;
  payload: Payload | null;
}

export interface TraceLog {
  readonly rays: readonly TracedRay[];
  readonly steps: readonly Step[];
  readonly starts: readonly number[];
  readonly total: number;
}

const WEIGHT: Readonly<Record<StepKind, number>> = { start: 5, box: 1.6, triangle: 1.6, call: 8, report: 2, accept: 2, end: 6 };

const three = (v: ArrayLike<number>): V3 => [v[0]!, v[1]!, v[2]!];

function mirrored(before: TracedRay | undefined, direction: V3): boolean {
  if (!before?.payload || before.payload.missed) return false;
  const n = before.payload.normal;
  const facing = 2 * dot(before.direction, n);
  return Math.hypot(...before.direction.map((d, k) => d - facing * n[k]! - direction[k]!)) < 0.01;
}

export function decode(events: readonly TraceEvent[]): TraceLog {
  const rays: TracedRay[] = [];
  const steps: Step[] = [];
  let limit = 0;
  const step = (kind: StepKind, e: Partial<Step>): void => {
    steps.push({ index: steps.length, ray: rays.length - 1, kind, node: -1, instance: -1, primitive: -1, hit: false, t: 0, shader: 0, accepted: true, limit, ...e });
  };
  events.forEach((e, i) => {
    if (e.kind === EVENT.start) {
      const next = events[i + 1];
      const direction = three(next?.v ?? [0, 0, 0]);
      const contribution = e.c & 0xff;
      const shading = rays.filter((r) => r.contribution !== 1);
      const role: Role = contribution === 1 ? "shadow" : !rays.length ? "camera" : mirrored(shading.at(-1), direction) ? "reflection" : "shading";
      limit = next?.v[3] ?? 0;
      rays.push({
        index: rays.length,
        role,
        flags: e.a,
        mask: e.b,
        contribution,
        multiplier: (e.c >> 8) & 0xff,
        miss: e.c >>> 16,
        origin: three(e.v),
        tMin: e.v[3],
        direction,
        tMax: limit,
        first: steps.length,
        last: steps.length,
        end: null,
        payload: null,
      });
      step("start", {});
      return;
    }
    const ray = rays.at(-1);
    if (!ray) return;
    const instance = e.b === NONE ? -1 : e.b;
    if (e.kind === EVENT.box) step("box", { node: e.a, instance, hit: e.c === 1 });
    else if (e.kind === EVENT.triangle) step("triangle", { instance: e.a, primitive: e.b, hit: e.c === 1, t: e.v[0] });
    else if (e.kind === EVENT.report) step("report", { instance: e.a, primitive: e.b, hit: e.c === 1, t: e.v[0] });
    else if (e.kind === EVENT.call) step("call", { shader: e.a & 0xff, accepted: (e.a & 0xff) !== ANY_HIT || e.a >>> 8 !== 0, instance, primitive: instance < 0 ? -1 : e.c, t: e.v[0] });
    else if (e.kind === EVENT.accept) {
      limit = e.v[0];
      step("accept", { instance: e.a, primitive: e.b, hit: true, t: e.v[0] });
    } else if (e.kind === EVENT.payload) ray.payload = { color: three(e.v), t: e.v[3], missed: e.a === 1, normal: [0, 0, 0], reflectance: 0 };
    else if (e.kind === EVENT.surface && ray.payload) {
      ray.payload.normal = three(e.v);
      ray.payload.reflectance = e.v[3];
    } else if (e.kind === EVENT.end) {
      ray.end = { hit: e.a === 1, instance: e.b, primitive: e.c, t: e.v[0], group: Math.round(e.v[1]), u: e.v[2], v: e.v[3] };
      step("end", { hit: e.a === 1, instance: e.a === 1 ? e.b : -1, primitive: e.c, t: e.v[0] });
    }
    ray.last = steps.length;
  });
  let total = 0;
  const starts = steps.map((s) => {
    const at = total;
    total += WEIGHT[s.kind];
    return at;
  });
  return { rays, steps, starts, total };
}

export function stepAt(log: TraceLog, time: number): number {
  let lo = 0;
  let hi = log.starts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (log.starts[mid]! < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function crossing(model: SceneModel, ray: Ray, node: number, instance: number): readonly [number, number] {
  const n = model.nodes[node]!;
  const m = instance >= 0 ? model.instances[instance] : null;
  return slab(n.lo, n.hi, m ? toObject(m.worldToObject, ray) : ray);
}

export interface Counts {
  readonly boxes: number;
  readonly entered: number;
  readonly triangles: number;
  readonly calls: ReadonlyMap<number, number>;
  readonly ignored: number;
}

export function countsOf(log: TraceLog, ray: TracedRay): Counts {
  const own = log.steps.slice(ray.first, ray.last);
  const calls = new Map<number, number>();
  for (const s of own) if (s.kind === "call") calls.set(s.shader, (calls.get(s.shader) ?? 0) + 1);
  const boxes = own.filter((s) => s.kind === "box");
  return {
    boxes: boxes.length,
    entered: boxes.filter((s) => s.hit).length,
    triangles: own.filter((s) => s.kind === "triangle").length,
    calls,
    ignored: own.filter((s) => s.kind === "call" && !s.accepted).length,
  };
}

export interface Rig {
  readonly eye: V3;
  readonly corner: V3;
  readonly across: V3;
  readonly down: V3;
}

export function rigOf(eye: V3, at: (x: number, y: number) => V3, size: readonly [number, number]): Rig {
  const [w, h] = size;
  const [a, b, c, d] = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)];
  const f = unit([0, 1, 2].map((k) => a[k]! + b[k]! + c[k]! + d[k]!) as V3);
  const flat = (v: V3): V3 => {
    const s = 1 / (dot(v, f) || 1e-6);
    return [v[0] * s, v[1] * s, v[2] * s];
  };
  const [p, q, r] = [flat(a), flat(b), flat(c)];
  const across = sub(q, p).map((v) => (v * w) / Math.max(1, w - 1)) as V3;
  const down = sub(r, p).map((v) => (v * h) / Math.max(1, h - 1)) as V3;
  return { eye, corner: [0, 1, 2].map((k) => p[k]! - (0.5 * across[k]!) / w - (0.5 * down[k]!) / h) as V3, across, down };
}

export function onPlane(rig: Rig, u: number, v: number, distance = 1): V3 {
  return [0, 1, 2].map((k) => rig.eye[k]! + (rig.corner[k]! + rig.across[k]! * u + rig.down[k]! * v) * distance) as V3;
}

export function depthOf(rig: Rig, p: V3): number {
  const n = cross(rig.across, rig.down);
  return dot(sub(p, rig.eye), n) / dot(rig.corner, n);
}

export function inFront(rig: Rig, a: V3, b: V3, near = 0.05): readonly [V3, V3] | null {
  const [da, db] = [depthOf(rig, a), depthOf(rig, b)];
  if (da < near && db < near) return null;
  const cut = (p: V3, q: V3, dp: number, dq: number): V3 => (dp >= near ? p : (p.map((v, k) => v + ((q[k]! - v) * (near - dp)) / (dq - dp)) as V3));
  return [cut(a, b, da, db), cut(b, a, db, da)];
}

export function toPlane(rig: Rig, p: V3): readonly [number, number] | null {
  const e = sub(p, rig.eye);
  const depth = depthOf(rig, p);
  if (!(depth > 1e-3)) return null;
  const q = [0, 1, 2].map((k) => e[k]! / depth - rig.corner[k]!) as V3;
  return [dot(q, rig.across) / dot(rig.across, rig.across), dot(q, rig.down) / dot(rig.down, rig.down)];
}

export interface Share {
  readonly ray: number;
  readonly color: V3;
  readonly lit: number | null;
}

export function shares(log: TraceLog): { readonly parts: readonly Share[]; readonly sum: V3 } {
  const sun = unit(SUN);
  const parts: Share[] = [];
  const sum: V3 = [0, 0, 0];
  let weight: V3 = [1, 1, 1];
  log.rays.forEach((r, i) => {
    const p = r.payload;
    if (!p || r.role === "shadow") return;
    const shadow = log.rays[i + 1];
    const lit = p.missed ? null : shadow?.role === "shadow" && shadow.payload?.missed ? Math.max(0, dot(p.normal, sun)) : 0;
    const scale = lit === null ? 1 : (1 - p.reflectance) * (0.3 + 0.7 * lit);
    const color = p.color.map((c, k) => weight[k]! * c * scale) as V3;
    color.forEach((c, k) => (sum[k]! += c));
    parts.push({ ray: i, color, lit });
    weight = weight.map((w, k) => w * p.reflectance * p.color[k]!) as V3;
  });
  return { parts, sum };
}
