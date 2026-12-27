import type { SceneModel } from "./scene.ts";
import type { Step, TraceLog, TracedRay } from "./trace.ts";
import { ANY_HIT, CLOSEST_HIT, INTERSECTION, HIT_GROUPS, MISS_SHADERS } from "./walk.ts";

export interface TreeNode {
  readonly node: number;
  readonly depth: number;
  readonly x: number;
  readonly parent: number;
  readonly leaf: boolean;
}

export interface TreePrimitive {
  readonly primitive: number;
  readonly x: number;
  readonly parent: number;
}

export interface Tree {
  readonly nodes: readonly TreeNode[];
  readonly primitives: readonly TreePrimitive[];
  readonly depth: number;
}

export function treeOf(model: SceneModel, root: number): Tree {
  const nodes: { node: number; depth: number; x: number; parent: number; leaf: boolean }[] = [];
  const primitives: { primitive: number; x: number; parent: number }[] = [];
  let depth = 0;
  const walk = (index: number, level: number, parent: number): number => {
    const n = model.nodes[index]!;
    const at = nodes.length;
    const own = { node: index, depth: level, x: 0, parent, leaf: n.count > 0 };
    nodes.push(own);
    depth = Math.max(depth, level);
    if (n.count > 0) {
      const from = primitives.length;
      for (let i = 0; i < n.count; i++) primitives.push({ primitive: n.first + i, x: from + i + 0.5, parent: at });
      own.x = from + n.count / 2;
    } else own.x = (walk(n.first, level + 1, at) + walk(n.first + 1, level + 1, at)) / 2;
    return own.x;
  };
  walk(root, 0, -1);
  const width = primitives.length;
  for (const list of [nodes, primitives]) for (const n of list) n.x /= width;
  return { nodes, primitives, depth };
}

export const LANES = ["ray generation", "traversal", "intersection", "any-hit", "closest-hit", "miss"] as const;

export function laneOf(s: Step): number {
  if (s.kind !== "call") return 1;
  return s.shader === INTERSECTION ? 2 : s.shader === ANY_HIT ? 3 : s.shader === CLOSEST_HIT ? 4 : 5;
}

export interface Bar {
  readonly lane: number;
  readonly from: number;
  readonly to: number;
  readonly step: number;
  readonly ray: number;
}

export function barsOf(log: TraceLog, rays: readonly TracedRay[] = log.rays): Bar[] {
  const out: Bar[] = [];
  const until = (i: number): number => log.starts[i + 1] ?? log.total;
  for (const ray of rays) {
    out.push({ lane: 0, from: log.starts[ray.first]!, to: until(ray.first), step: ray.first, ray: ray.index });
    for (let i = ray.first + 1; i < ray.last; i++) {
      const s = log.steps[i]!;
      const lane = s.kind === "end" ? 0 : laneOf(s);
      const last = out.at(-1)!;
      if (last.lane === lane && lane === 1 && last.ray === ray.index) out[out.length - 1] = { ...last, to: until(i) };
      else out.push({ lane, from: log.starts[i]!, to: until(i), step: i, ray: ray.index });
    }
  }
  return out;
}

export interface Frame {
  readonly ray: number;
  readonly depth: number;
  readonly from: number;
  readonly to: number;
}

export function looped(log: TraceLog): Frame[] {
  return log.rays.map((r) => ({ ray: r.index, depth: 1, from: log.starts[r.first]!, to: log.starts[r.last] ?? log.total }));
}

export function nested(log: TraceLog): Frame[] {
  let depth = 0;
  return looped(log).map((f) => {
    const shadow = log.rays[f.ray]!.contribution === 1;
    if (!shadow) depth++;
    return shadow ? { ...f, depth: depth + 1 } : { ...f, depth, to: log.total };
  });
}

export interface Lookup {
  readonly table: "hit" | "miss";
  readonly record: number;
  readonly shaders: readonly number[];
}

export function lookup(model: SceneModel, ray: TracedRay, instance: number): Lookup {
  if (instance < 0) return { table: "miss", record: ray.miss, shaders: [MISS_SHADERS[ray.miss] ?? 0] };
  const record = ray.contribution + (model.instances[instance]?.hitGroupOffset ?? 0);
  return { table: "hit", record, shaders: HIT_GROUPS[record] ?? [] };
}

export function spread(work: readonly number[]): { readonly most: number; readonly mean: number; readonly idle: number } {
  const most = Math.max(0, ...work);
  const mean = work.reduce((a, b) => a + b, 0) / Math.max(1, work.length);
  return { most, mean, idle: most ? 1 - mean / most : 0 };
}
