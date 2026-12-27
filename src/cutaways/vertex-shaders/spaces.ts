import { chain, identity, invert, lookAt, multiply, perspective, project, scaling, transform, translation, type Mat4, type V3, type V4 } from "../shaders/matrix.ts";
import type { Origin, Space } from "../shaders/pictures.ts";
import type { FrameValues } from "../shaders/scene.ts";
import type { Box } from "../shaders/sheet.ts";

export type SpaceId = "object" | "world" | "clip" | "ndc" | "screen";

export const SPACES: readonly { readonly id: SpaceId; readonly name: string; readonly by: string }[] = [
  { id: "object", name: "Object space", by: "as stored" },
  { id: "world", name: "World space", by: "model matrix" },
  { id: "clip", name: "Clip space", by: "view, projection" },
  { id: "ndc", name: "NDC", by: "divide by w" },
  { id: "screen", name: "Screen", by: "viewport" },
];

export interface Canvas {
  readonly w: number;
  readonly h: number;
}

export interface Look {
  readonly yaw: number;
  readonly pitch: number;
  readonly up?: V3;
}

const LOOKS: Record<Exclude<SpaceId, "screen">, Look> = {
  object: { yaw: 0.5, pitch: 0.42 },
  world: { yaw: 1.05, pitch: 0.34 },
  clip: { yaw: 1.05, pitch: 0.34 },
  ndc: { yaw: 0.62, pitch: 0.3 },
};

const AWAY = 5;

function ball(points: readonly V3[]): { centre: V3; radius: number } {
  const centre: V3 = [0, 1, 2].map((k) => {
    const list = points.map((p) => p[k]!);
    return (Math.min(...list) + Math.max(...list)) / 2;
  }) as V3;
  return { centre, radius: Math.max(1e-3, ...points.map((p) => Math.hypot(p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]))) };
}

export function orbit(look: Look, aspect: number, points: readonly V3[]): Mat4 {
  const { centre, radius } = ball(points);
  const far = radius * AWAY;
  const eye: V3 = [
    centre[0] + Math.sin(look.yaw) * Math.cos(look.pitch) * far,
    centre[1] + Math.sin(look.pitch) * far,
    centre[2] + Math.cos(look.yaw) * Math.cos(look.pitch) * far,
  ];
  return multiply(perspective(2 * Math.atan(1 / AWAY), aspect, far - radius * 2.2, far + radius * 2.2), lookAt(eye, centre, look.up ?? [0, 1, 0]));
}

export function toPlot(origin: Origin, v: V4): V4 {
  return origin === "whole" ? [v[0], v[1], v[3], 1] : v;
}

export function placeIn(space: Space, canvas: Canvas, object: ArrayLike<number>, clip: ArrayLike<number>): V3 {
  const source: V4 = space.origin === "object" ? [object[0] ?? 0, object[1] ?? 0, object[2] ?? 0, 1] : toPlot(space.origin, [clip[0] ?? 0, clip[1] ?? 0, clip[2] ?? 0, clip[3] ?? 1]);
  const p = project(space.matrix, source);
  return [((p[0] + 1) / 2) * canvas.w, ((1 - p[1]) / 2) * canvas.h, p[2]];
}

export function fitInto(matrix: Mat4, points: readonly V4[], box: Box, canvas: Canvas, base: Mat4 = identity()): Mat4 {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const v of points) {
    const p = project(matrix, v);
    x0 = Math.min(x0, p[0]);
    x1 = Math.max(x1, p[0]);
    y0 = Math.min(y0, p[1]);
    y1 = Math.max(y1, p[1]);
  }
  const bw = (box.w / canvas.w) * 2;
  const bh = (box.h / canvas.h) * 2;
  const s = Math.min(bw / Math.max(1e-6, x1 - x0), bh / Math.max(1e-6, y1 - y0));
  const cx = ((box.x + box.w / 2) / canvas.w) * 2 - 1;
  const cy = 1 - ((box.y + box.h / 2) / canvas.h) * 2;
  return chain(translation(cx, cy, 0), scaling(s, s, 1), translation(-(x0 + x1) / 2, -(y0 + y1) / 2, 0), matrix, base);
}

export function volume(values: FrameValues): V4[] {
  const out: V4[] = [];
  for (const [z, w] of [[0, values.near], [values.far, values.far]] as const) {
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) out.push([x * w, y * w, z, w]);
  }
  return out;
}

export const VOLUME_EDGES: readonly (readonly [number, number])[] = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

export function eyeClip(values: FrameValues): V4 {
  return transform(values.viewProj, [...values.eye, 1]);
}

const CLIP_PLOT = ((): Mat4 => {
  const m = identity();
  m[10] = -1;
  return m;
})();

const NDC_PLOT = chain(scaling(1.4, 1, -1.4), translation(0, 0, -0.5));

export interface SpaceOptions {
  readonly look?: Look;
  readonly around?: readonly V4[];
}

export function onPlane(matrix: Mat4): Mat4 {
  const drop = new Float32Array(16);
  drop[0] = 1;
  drop[5] = 1;
  drop[10] = 0.01;
  drop[14] = 1;
  drop[15] = 1;
  return multiply(matrix, drop);
}

export function spaceIn(id: SpaceId, values: FrameValues, box: Box, canvas: Canvas, bounds: readonly V4[], options: SpaceOptions = {}): Space {
  const aspect = canvas.w / canvas.h;
  if (id === "screen") {
    const m = identity();
    m[0] = box.w / canvas.w;
    m[5] = box.h / canvas.h;
    m[12] = ((box.x + box.w / 2) / canvas.w) * 2 - 1;
    m[13] = 1 - ((box.y + box.h / 2) / canvas.h) * 2;
    return { matrix: m, origin: "clip" };
  }
  const look = options.look ?? LOOKS[id];
  const place = (base: Mat4, points: readonly V4[], origin: Origin): Space => {
    const spots = points.map((v) => project(base, toPlot(origin, v)));
    const camera = orbit(look, aspect, spots);
    return { matrix: fitInto(camera, spots.map((p) => [...p, 1] as V4), box, canvas, base), origin };
  };
  if (id === "object") return place(identity(), options.around ?? bounds, "object");
  const corners = volume(values);
  if (id === "world") return place(invert(values.viewProj), options.around ?? [...corners, eyeClip(values)], "clip");
  if (id === "clip") return place(CLIP_PLOT, options.around ?? [...corners, [0, 0, 0, 0]], "whole");
  return place(NDC_PLOT, options.around ?? corners, "clip");
}

export function meshBounds(data: Float32Array, stride: number): V4[] {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < data.length; i += stride) {
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k]!, data[i + k]!);
      high[k] = Math.max(high[k]!, data[i + k]!);
    }
  }
  const out: V4[] = [];
  for (const x of [low[0]!, high[0]!]) for (const y of [low[1]!, high[1]!]) for (const z of [low[2]!, high[2]!]) out.push([x, y, z, 1]);
  return out;
}

export function affine(points: readonly V3[], images: readonly V3[]): Mat4 | null {
  if (points.length < 4) return null;
  const from = new Float32Array(16);
  const to = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    from.set([...points[c]!, 1], c * 4);
    to.set([...images[c]!, 1], c * 4);
  }
  return multiply(to, invert(from));
}

export function pickSpread(points: readonly V3[]): number[] {
  if (points.length < 4) return [];
  const far = (score: (p: V3) => number): number => points.reduce((best, p, i) => (score(p) > score(points[best]!) ? i : best), 0);
  const a = 0;
  const pa = points[a]!;
  const b = far((p) => Math.hypot(p[0] - pa[0], p[1] - pa[1], p[2] - pa[2]));
  const pb = points[b]!;
  const area = (p: V3): V3 => {
    const u: V3 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
    const v: V3 = [p[0] - pa[0], p[1] - pa[1], p[2] - pa[2]];
    return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  };
  const c = far((p) => Math.hypot(...area(p)));
  const n = area(points[c]!);
  const d = far((p) => Math.abs((p[0] - pa[0]) * n[0] + (p[1] - pa[1]) * n[1] + (p[2] - pa[2]) * n[2]));
  return [a, b, c, d];
}
