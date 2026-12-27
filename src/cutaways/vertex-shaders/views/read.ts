import type { V4 } from "../../shaders/matrix.ts";
import type { CullSetting } from "../../shaders/preset.ts";
import { FLOATS_PER_VERTEX, type FrameValues } from "../../shaders/scene.ts";
import type { StageOutput, VertexStage } from "../../shaders/vertex-stage.ts";

export interface VertexRead {
  readonly outputs: readonly StageOutput[];
  readonly position: number;
  readonly vertices: number;
  readonly instances: number;
  readonly mesh: Float32Array;
  readonly data: Float32Array;
  readonly values: FrameValues;
  readonly shared: Shared;
}

export interface Shared {
  readonly first: Uint32Array;
  readonly distinct: number;
}

const kept = new WeakMap<Float32Array, Shared>();

export function shareVertices(mesh: Float32Array): Shared {
  const known = kept.get(mesh);
  if (known) return known;
  const count = mesh.length / FLOATS_PER_VERTEX;
  const first = new Uint32Array(count);
  const seen = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    let key = "";
    for (let k = 0; k < FLOATS_PER_VERTEX; k++) key += `${Math.round(mesh[i * FLOATS_PER_VERTEX + k]! * 1e4)},`;
    const at = seen.get(key);
    if (at === undefined) seen.set(key, i);
    first[i] = at ?? i;
  }
  const out = { first, distinct: seen.size };
  kept.set(mesh, out);
  return out;
}

export function collapsed(mesh: Float32Array): boolean {
  return [0, 1, 2].every((k) => mesh[k] === mesh[FLOATS_PER_VERTEX + k] && mesh[k] === mesh[FLOATS_PER_VERTEX * 2 + k]);
}

export async function readVertices(stage: VertexStage, mesh: Float32Array, values: FrameValues): Promise<VertexRead> {
  return {
    outputs: stage.tool.plan.outputs,
    position: stage.tool.plan.position,
    vertices: stage.vertices,
    instances: stage.instances,
    mesh,
    data: await stage.readAll(),
    values,
    shared: shareVertices(mesh),
  };
}

export function output(read: VertexRead, i: number, slot: number): V4 {
  const at = (i * read.outputs.length + slot) * 4;
  const d = read.data;
  return [d[at] ?? 0, d[at + 1] ?? 0, d[at + 2] ?? 0, d[at + 3] ?? 0];
}

export function clipOf(read: VertexRead, i: number): V4 {
  return output(read, i, read.position);
}

export function stored(read: VertexRead, i: number, offset: number, size: number): number[] {
  const at = (i % read.vertices) * FLOATS_PER_VERTEX + offset;
  return Array.from(read.mesh.subarray(at, at + size));
}

export function screenOf(read: VertexRead, i: number): readonly [number, number, number] {
  const [x, y, z, w] = clipOf(read, i);
  return [((x / w + 1) / 2) * read.values.width, ((1 - y / w) / 2) * read.values.height, z / w];
}

export function frontFacing(read: VertexRead, triangle: number): boolean {
  const a = screenOf(read, triangle * 3);
  const b = screenOf(read, triangle * 3 + 1);
  const c = screenOf(read, triangle * 3 + 2);
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0;
}

export function nearest(read: VertexRead, cull: CullSetting, spot: (i: number) => readonly number[], x: number, y: number, reach = Infinity): number {
  const total = read.vertices * read.instances;
  let best = -1;
  let score = reach * reach;
  let depth = Infinity;
  for (let t = 0; t < total / 3; t++) {
    const front = frontFacing(read, t);
    if (cull !== "none" && front !== (cull === "back")) continue;
    for (let i = t * 3; i < t * 3 + 3; i++) {
      const p = spot(i);
      const d = (p[0]! - x) ** 2 + (p[1]! - y) ** 2;
      const z = p[2] ?? 0;
      if (d > score + 4 || (d > score - 4 && z >= depth)) continue;
      best = i;
      score = Math.min(score, d);
      depth = z;
    }
  }
  return best;
}

export function towards(read: VertexRead, cull: CullSetting, from: number, dx: number, dy: number, far: boolean): number {
  const at = screenOf(read, from);
  const total = read.vertices * read.instances;
  const least = far ? read.values.width * 0.08 : 0.75;
  let best = from;
  let score = Infinity;
  for (let t = 0; t < total / 3; t++) {
    const front = frontFacing(read, t);
    if (cull !== "none" && front !== (cull === "back")) continue;
    for (let i = t * 3; i < t * 3 + 3; i++) {
      const p = screenOf(read, i);
      const x = p[0] - at[0];
      const y = p[1] - at[1];
      const along = x * dx + y * dy;
      const across = Math.abs(x * dy - y * dx);
      if (along < least || across > along * 1.2) continue;
      const cost = along + across * 2 + (p[2] - at[2]) * 4;
      if (cost < score) {
        score = cost;
        best = i;
      }
    }
  }
  return best;
}

export function coordsOnPlane(clip: V4): readonly number[] {
  return [clip[0] / clip[3], clip[1] / clip[3]];
}
