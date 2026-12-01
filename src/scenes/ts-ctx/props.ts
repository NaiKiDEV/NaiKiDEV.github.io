import { BufferGeometry, CatmullRomCurve3, EdgesGeometry, Float32BufferAttribute, LineSegments, Mesh, Vector3, type Material } from "three";
import { ACCENT, INK, lineMaterial, surfaceMaterial, type LineMaterial } from "../../scene/materials";
import type { Vec3 } from "../../scene/types";

export interface Prop {
  mesh: Mesh;
  edges: LineMaterial;
  surface: Material;
  fade(opacity: number): void;
  glow(amount: number): void;
}

export function prop(geometry: BufferGeometry, tone: number): Prop {
  const surface = surfaceMaterial(tone);
  const mesh = new Mesh(geometry, surface);
  mesh.castShadow = true;
  const edges = lineMaterial({ color: INK, opacity: 1 });
  const lines = new LineSegments(new EdgesGeometry(geometry, 30), edges);
  lines.computeLineDistances();
  mesh.add(lines);
  return {
    mesh,
    edges,
    surface,
    fade(opacity) {
      const see = Math.max(Math.min(opacity, 1), 0);
      const transparent = see < 0.999;
      if (surface.transparent !== transparent) {
        surface.transparent = transparent;
        surface.depthWrite = !transparent;
        surface.needsUpdate = true;
      }
      surface.opacity = see;
      edges.uniforms.uOpacity.value = see;
      mesh.visible = see > 0.01;
    },
    glow(amount) {
      edges.uniforms.uColor.value.copy(INK).lerp(ACCENT, Math.max(Math.min(amount, 1), 0));
    },
  };
}

export function strokes(points: readonly number[], options: { opacity?: number; dash?: number; accent?: boolean } = {}): { lines: LineSegments; material: LineMaterial } {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
  const material = lineMaterial({ color: options.accent ? ACCENT : INK, opacity: options.opacity ?? 1, dash: options.dash ?? 0 });
  const lines = new LineSegments(geometry, material);
  lines.computeLineDistances();
  lines.frustumCulled = false;
  return { lines, material };
}

export function curveOf(path: readonly Vec3[]): CatmullRomCurve3 {
  return new CatmullRomCurve3(path.map((p) => new Vector3(...p)), false, "centripetal");
}

export function phaseIn(t: number, start: number, length: number): number {
  return Math.min(Math.max((t - start) / length, 0), 1);
}
