import { cross, dot, lookAt, multiply, perspective, sub, transform, unit, type Mat4, type V3 } from "../../shaders/matrix.ts";
import { hex, rgb, rgba, type Tone } from "../../shaders/palette.ts";
import type { Box, LineStyle, Sheet } from "../../shaders/sheet.ts";
import type { SceneModel } from "../scene.ts";
import { onPlane, type Rig } from "../trace.ts";
import { vertex } from "../walk.ts";

export interface Shot {
  readonly eye: V3;
  readonly at: V3;
  readonly radius: number;
}

export const mixShot = (a: Shot, b: Shot, t: number): Shot => {
  const k = (p: V3, q: V3): V3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
  return { eye: k(a.eye, b.eye), at: k(a.at, b.at), radius: a.radius + (b.radius - a.radius) * t };
};

export const place = (m: Float32Array, p: V3): V3 => {
  const [x, y, z] = transform(m, [p[0], p[1], p[2], 1]);
  return [x, y, z];
};

const NEAR = 0.05;

export class View {
  readonly shot: Shot;
  readonly box: Box;
  private readonly m: Mat4;
  private readonly half: number;

  constructor(shot: Shot, box: Box) {
    this.shot = shot;
    this.box = box;
    const aspect = box.w / Math.max(1, box.h);
    this.half = (shot.radius / Math.hypot(...sub(shot.eye, shot.at))) * Math.max(1, 1 / aspect);
    this.m = multiply(perspective(Math.atan(this.half) * 2, aspect, NEAR, 60), lookAt(shot.eye, shot.at, [0, 1, 0]));
  }

  clip(p: V3): readonly [number, number, number, number] {
    return transform(this.m, [p[0], p[1], p[2], 1]);
  }

  point(p: V3): readonly [number, number] {
    const [x, y, , w] = this.clip(p);
    const d = Math.max(NEAR, w);
    return [this.box.x + ((x / d + 1) / 2) * this.box.w, this.box.y + ((1 - y / d) / 2) * this.box.h];
  }

  segment(a: V3, b: V3): readonly [readonly [number, number], readonly [number, number]] | null {
    const [wa, wb] = [this.clip(a)[3], this.clip(b)[3]];
    if (wa < NEAR && wb < NEAR) return null;
    const cut = (p: V3, q: V3, wp: number, wq: number): V3 => {
      if (wp >= NEAR) return p;
      const t = (NEAR - wp) / (wq - wp);
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    };
    return [this.point(cut(a, b, wa, wb)), this.point(cut(b, a, wb, wa))];
  }

  onPlane(rig: Rig, distance: number, x: number, y: number): readonly [number, number] | null {
    const { eye, at } = this.shot;
    const forward = unit(sub(at, eye));
    const right = unit(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    const nx = (((x - this.box.x) / this.box.w) * 2 - 1) * this.half * (this.box.w / this.box.h);
    const ny = (1 - ((y - this.box.y) / this.box.h) * 2) * this.half;
    const d = [0, 1, 2].map((k) => forward[k]! + right[k]! * nx + up[k]! * ny) as V3;
    const corner = onPlane(rig, 0, 0, distance);
    const n = cross(rig.across, rig.down);
    const t = dot(sub(corner, eye), n) / dot(d, n);
    if (!(t > 0)) return null;
    const p = sub([eye[0] + d[0] * t, eye[1] + d[1] * t, eye[2] + d[2] * t], corner);
    const u = dot(p, rig.across) / dot(rig.across, rig.across) / distance;
    const v = dot(p, rig.down) / dot(rig.down, rig.down) / distance;
    return u >= 0 && v >= 0 && u < 1 && v < 1 ? [u, v] : null;
  }
}

export function corners(lo: V3, hi: V3, m: Float32Array | null): V3[] {
  return Array.from({ length: 8 }, (_, k): V3 => {
    const p: V3 = [k & 1 ? hi[0] : lo[0], k & 2 ? hi[1] : lo[1], k & 4 ? hi[2] : lo[2]];
    return m ? place(m, p) : p;
  });
}

export const EDGES = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((k) => [1, 2, 4].filter((bit) => !(k & bit)).map((bit) => [k, k | bit] as const));

export function wire(sheet: Sheet, view: View, points: readonly V3[], style: LineStyle): void {
  const c = sheet.ctx;
  c.strokeStyle = rgba(style.tone ?? "line-strong", style.alpha ?? 1);
  c.lineWidth = style.width ?? 1;
  c.setLineDash((style.dash ?? []) as number[]);
  c.beginPath();
  for (const [i, j] of EDGES) {
    const s = view.segment(points[i]!, points[j]!);
    if (!s) continue;
    c.moveTo(...s[0]);
    c.lineTo(...s[1]);
  }
  c.stroke();
  c.setLineDash([]);
}

export function stretch(sheet: Sheet, view: View, a: V3, b: V3, style: LineStyle): void {
  const s = view.segment(a, b);
  if (s) sheet.line([s[0], s[1]], style);
}

interface Face {
  readonly points: readonly V3[];
  readonly center: V3;
  readonly normal: V3;
}

interface Solid {
  readonly center: V3;
  readonly faces: readonly Face[];
}

const LIGHT = unit([0.6, 0.75, 0.5]);

const middle = (points: readonly V3[]): V3 => [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k]!, 0) / points.length) as V3;

function solids(model: SceneModel): Map<number, Solid> {
  const out = new Map<number, Solid>();
  model.instances.forEach((inst, index) => {
    const blas = model.blases[inst.blas]!;
    if (blas.kind !== "triangles" || !blas.opaque || blas.primitives < 3) return;
    const faces = Array.from({ length: blas.primitives }, (_, i): Face => {
      const points = [0, 1, 2].map((k) => place(inst.objectToWorld, vertex(model, blas.firstTriangle + i, k)));
      const normal = place(inst.objectToWorld, middle([3, 4, 5].map((k) => vertex(model, blas.firstTriangle + i, k))));
      const base = place(inst.objectToWorld, [0, 0, 0]);
      return { points, center: middle(points), normal: unit(sub(normal, base)) };
    });
    out.set(index, { center: middle(faces.map((f) => f.center)), faces });
  });
  return out;
}

function shade(level: number): string {
  const [a, b] = [rgb("bg"), rgb("text")];
  const k = 0.13 + 0.42 * level;
  return `rgb(${[0, 1, 2].map((i) => Math.round((a[i]! + (b[i]! - a[i]!) * k) * 255)).join(" ")})`;
}

const HOLES = 4;
const HOLE_RADIUS = 0.78 / 4;

export class World {
  readonly model: SceneModel;
  private readonly solids: Map<number, Solid>;
  private readonly layers = new Map<string, { key: string; canvas: HTMLCanvasElement }>();

  constructor(model: SceneModel) {
    this.model = model;
    this.solids = solids(model);
  }

  draw(sheet: Sheet, view: View, slot: string, cast?: readonly number[]): void {
    const { box, shot } = view;
    const key = [box.x, box.y, box.w, box.h, sheet.dpr, ...shot.eye, ...shot.at, shot.radius, cast].join();
    let layer = this.layers.get(slot);
    if (!layer) {
      layer = { key: "", canvas: document.createElement("canvas") };
      this.layers.set(slot, layer);
    }
    if (layer.key !== key) {
      layer.key = key;
      layer.canvas.width = Math.max(1, Math.round(box.w * sheet.dpr));
      layer.canvas.height = Math.max(1, Math.round(box.h * sheet.dpr));
      const c = layer.canvas.getContext("2d")!;
      c.setTransform(sheet.dpr, 0, 0, sheet.dpr, -box.x * sheet.dpr, -box.y * sheet.dpr);
      this.render(c, view, cast);
    }
    sheet.ctx.drawImage(layer.canvas, box.x, box.y, box.w, box.h);
  }

  private render(c: CanvasRenderingContext2D, view: View, cast?: readonly number[]): void {
    this.ground(c, view);
    const eye = view.shot.eye;
    const away = (p: V3): number => Math.hypot(...sub(p, eye));
    const parts: { far: number; draw: () => void }[] = [];
    this.model.instances.forEach((inst, index) => {
      if (cast && !cast.includes(index)) return;
      const solid = this.solids.get(index);
      if (solid) parts.push({ far: away(solid.center), draw: () => this.faces(c, view, solid, away) });
      const blas = this.model.blases[inst.blas]!;
      const center = place(inst.objectToWorld, [0, 0, 0]);
      if (blas.kind === "boxes") parts.push({ far: away(center), draw: () => this.sphere(c, view, center, inst.objectToWorld[0]!) });
      else if (!blas.opaque) parts.push({ far: away(center), draw: () => this.panel(c, view, inst.objectToWorld) });
    });
    parts.sort((a, b) => b.far - a.far);
    for (const p of parts) p.draw();
  }

  private ground(c: CanvasRenderingContext2D, view: View): void {
    const line = (a: V3, b: V3): void => {
      const s = view.segment(a, b);
      if (!s) return;
      c.moveTo(...s[0]);
      c.lineTo(...s[1]);
    };
    c.strokeStyle = rgba("line-strong", 0.55);
    c.lineWidth = 1;
    c.beginPath();
    for (let x = -4; x <= 4; x++) line([x, 0, -4], [x, 0, 6]);
    for (let z = -4; z <= 6; z++) line([-4, 0, z], [4, 0, z]);
    c.stroke();
  }

  private faces(c: CanvasRenderingContext2D, view: View, solid: Solid, away: (p: V3) => number): void {
    const { eye } = view.shot;
    const seen = solid.faces.filter((f) => dot(f.normal, sub(eye, f.center)) > 0).map((f) => ({ f, far: away(f.center) }));
    seen.sort((a, b) => b.far - a.far);
    c.lineWidth = 0.6;
    c.lineJoin = "round";
    for (const { f } of seen) {
      c.beginPath();
      f.points.forEach((p, i) => (i ? c.lineTo(...view.point(p)) : c.moveTo(...view.point(p))));
      c.closePath();
      c.fillStyle = shade(Math.max(0, dot(f.normal, LIGHT)));
      c.fill();
      c.strokeStyle = rgba("bg", 0.55);
      c.stroke();
    }
  }

  private sphere(c: CanvasRenderingContext2D, view: View, center: V3, r: number): void {
    const { eye } = view.shot;
    const to = sub(eye, center);
    const d = Math.hypot(...to);
    const n = unit(to);
    const u = unit(cross(n, [0, 1, 0]));
    const v = cross(u, n);
    const base = center.map((x, k) => x + (n[k]! * r * r) / d) as V3;
    const wide = r * Math.sqrt(Math.max(0, 1 - (r * r) / (d * d)));
    const loop = (at: V3, a: V3, b: V3, size: number, hide: boolean): void => {
      let open = false;
      for (let i = 0; i <= 64; i++) {
        const t = (i / 64) * Math.PI * 2;
        const p = at.map((x, k) => x + (a[k]! * Math.cos(t) + b[k]! * Math.sin(t)) * size) as V3;
        if (hide && dot(sub(p, center), to) < r * r) {
          open = false;
          continue;
        }
        if (open) c.lineTo(...view.point(p));
        else c.moveTo(...view.point(p));
        open = true;
      }
    };
    c.beginPath();
    loop(base, u, v, wide, false);
    c.closePath();
    c.fillStyle = shade(0.35);
    c.fill();
    c.strokeStyle = rgba("text", 0.5);
    c.lineWidth = 1;
    c.stroke();
    c.beginPath();
    for (const y of [-0.6, -0.2, 0.2, 0.6]) loop([center[0], center[1] + y * r, center[2]], [1, 0, 0], [0, 0, 1], r * Math.sqrt(1 - y * y), true);
    c.strokeStyle = rgba("text", 0.16);
    c.stroke();
  }

  private panel(c: CanvasRenderingContext2D, view: View, m: Float32Array): void {
    const path = (points: readonly V3[]): void => {
      points.forEach((p, i) => (i ? c.lineTo(...view.point(place(m, p))) : c.moveTo(...view.point(place(m, p)))));
      c.closePath();
    };
    c.save();
    c.beginPath();
    path([[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]]);
    c.clip();
    for (let i = 0; i <= HOLES; i++) {
      for (let j = 0; j <= HOLES; j++) {
        const at: V3 = [(i / HOLES) * 2 - 1, 0, (j / HOLES) * 2 - 1];
        path(Array.from({ length: 28 }, (_, k): V3 => [at[0] + Math.cos((k / 28) * Math.PI * 2) * HOLE_RADIUS, 0, at[2] + Math.sin((k / 28) * Math.PI * 2) * HOLE_RADIUS]));
      }
    }
    c.fillStyle = shade(0.72);
    c.fill("evenodd");
    c.strokeStyle = rgba("bg", 0.5);
    c.lineWidth = 0.8;
    c.stroke();
    c.restore();
  }
}

export function openPlane(sheet: Sheet, view: View, rig: Rig, distance: number, filled: boolean): void {
  const c = sheet.ctx;
  const quad = ([[0, 0], [1, 0], [1, 1], [0, 1]] as const).map(([u, v]) => view.point(onPlane(rig, u, v, distance)));
  c.save();
  c.globalCompositeOperation = filled ? "destination-out" : "source-over";
  c.fillStyle = filled ? "#000" : hex("bg");
  c.beginPath();
  quad.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.fill();
  c.restore();
  sheet.line(quad, { tone: "text", alpha: 0.65, width: 1 }, true);
  for (const q of quad) sheet.line([view.point(rig.eye), q], { tone: "muted", alpha: 0.35, width: 1 });
}

export function eyeMark(sheet: Sheet, view: View, rig: Rig, tone: Tone = "text"): void {
  const [x, y] = view.point(rig.eye);
  sheet.dot(x, y, 3.4, "bg");
  sheet.ring(x, y, 3.4, { tone, width: 1.4 });
  sheet.dot(x, y, 1.3, tone);
}
