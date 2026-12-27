import { cross, dot, invert, sub, transform, unit, type Mat4, type V3 } from "../../shaders/matrix.ts";
import { affine, pickSpread } from "../spaces.ts";
import { clipOf, output, stored, type VertexRead } from "./read.ts";

export interface Cut {
  readonly segments: readonly (readonly [readonly [number, number], readonly [number, number]])[];
  readonly right: readonly [number, number];
  readonly stretched: readonly [number, number];
  readonly surface: readonly [number, number];
  readonly angles: { readonly returned: number; readonly stretched: number };
}

export interface Placed {
  readonly world: readonly V3[];
  readonly matrix: Mat4 | null;
}

const placed = new WeakMap<VertexRead, Placed>();

export function placeRead(read: VertexRead): Placed {
  const known = placed.get(read);
  if (known) return known;
  const back = invert(read.values.viewProj);
  const world = Array.from({ length: read.vertices }, (_, i): V3 => {
    const [x, y, z, w] = transform(back, clipOf(read, i));
    return [x / w, y / w, z / w];
  });
  const objects = Array.from({ length: read.vertices }, (_, i) => stored(read, i, 0, 3) as V3);
  const ids = pickSpread(objects);
  const matrix = affine(ids.map((i) => objects[i]!), ids.map((i) => world[i]!));
  const out = { world, matrix };
  placed.set(read, out);
  return out;
}

function join(segments: [V3, V3][], start: V3): [V3, V3][] {
  const near = (a: V3, b: V3): boolean => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-3;
  const left = new Set(segments);
  const out: [V3, V3][] = [];
  const open: V3[] = [start];
  while (open.length) {
    const at = open.pop()!;
    for (const s of left) {
      const far = near(s[0], at) ? s[1] : near(s[1], at) ? s[0] : null;
      if (!far) continue;
      left.delete(s);
      out.push(s);
      open.push(far);
    }
  }
  return out;
}

export function cutAt(read: VertexRead, vertex: number, normalSlot: number): Cut | null {
  const { world, matrix } = placeRead(read);
  const at = world[vertex % read.vertices];
  if (!at || !matrix) return null;
  const returned = unit(output(read, vertex, normalSlot).slice(0, 3) as V3);
  const raw = transform(matrix, [...stored(read, vertex, 3, 3), 0]);
  const stretched = unit([raw[0], raw[1], raw[2]]);
  const faces: V3 = [0, 0, 0];
  const n = read.vertices / 3;
  const touches = (p: V3): boolean => Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) < 1e-3;
  for (let t = 0; t < n; t++) {
    const tri = [world[t * 3]!, world[t * 3 + 1]!, world[t * 3 + 2]!] as const;
    if (!tri.some(touches)) continue;
    const f = cross(sub(tri[1], tri[0]), sub(tri[2], tri[0]));
    for (let k = 0; k < 3; k++) faces[k]! += f[k]!;
  }
  const facing = unit(faces);
  const axis = cross(returned, stretched);
  const through = Math.hypot(...axis) > 0.02 ? unit(axis) : unit(cross(returned, Math.abs(returned[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  const lift: V3 = [0, 1, 0];
  const flat = sub(lift, [through[0] * dot(lift, through), through[1] * dot(lift, through), through[2] * dot(lift, through)]);
  const up = Math.hypot(...flat) > 0.05 ? unit(flat) : unit(cross(through, [1, 0, 0]));
  const across = cross(up, through);
  const put = (v: V3): readonly [number, number] => [dot(v, across), dot(v, up)];
  const segments: [V3, V3][] = [];
  for (let t = 0; t < n; t++) {
    const tri = [world[t * 3]!, world[t * 3 + 1]!, world[t * 3 + 2]!];
    const side = tri.map((p) => {
      const d = dot(sub(p, at), through);
      return Math.abs(d) < 1e-6 ? 1e-6 : d;
    });
    const hits: V3[] = [];
    for (let k = 0; k < 3; k++) {
      const a = side[k]!;
      const b = side[(k + 1) % 3]!;
      if (a > 0 === b > 0) continue;
      const u = a / (a - b);
      const p = tri[k]!;
      const q = tri[(k + 1) % 3]!;
      hits.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u]);
    }
    if (hits.length === 2) segments.push([hits[0]!, hits[1]!]);
  }
  const along = unit(cross(through, facing));
  const degrees = (v: V3): number => (Math.acos(Math.min(1, Math.abs(dot(v, along)))) * 180) / Math.PI;
  return {
    segments: join(segments, at).map(([a, b]) => [put(sub(a, at)), put(sub(b, at))] as const),
    right: put(returned),
    stretched: put(stretched),
    surface: put(along),
    angles: { returned: degrees(returned), stretched: degrees(stretched) },
  };
}
