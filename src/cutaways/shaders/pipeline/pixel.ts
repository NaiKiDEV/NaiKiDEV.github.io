import type { BlendSetting, CullSetting, ResolvedScene } from "../preset.ts";
import type { Capture, Fragment, Raster } from "../probe.ts";

export interface Step {
  readonly triangle: number;
  readonly depth: number;
  readonly front: boolean;
  readonly passed: boolean;
  readonly discarded: boolean;
  readonly storedBefore: number;
  readonly storedAfter: number;
  readonly output: readonly number[] | null;
  readonly before: readonly number[];
  readonly after: readonly number[];
}

export function visibleSide(cull: CullSetting, front: boolean): boolean {
  return cull === "none" || (cull === "back" ? front : !front);
}

export function mixColor(mode: BlendSetting, src: readonly number[], dst: readonly number[]): number[] {
  const a = src[3] ?? 1;
  const clamp = (v: number): number => Math.min(1, Math.max(0, v));
  if (mode === "alpha") return [0, 1, 2, 3].map((i) => clamp(i < 3 ? (src[i] ?? 0) * a + (dst[i] ?? 0) * (1 - a) : a + (dst[3] ?? 0) * (1 - a)));
  if (mode === "add") return [0, 1, 2, 3].map((i) => clamp((src[i] ?? 0) + (dst[i] ?? 0)));
  return [0, 1, 2, 3].map((i) => clamp(src[i] ?? 0));
}

export function replay(fragments: readonly Fragment[], outputs: readonly (ArrayLike<number> | null | undefined)[], scene: ResolvedScene): Step[] {
  let stored = 1;
  let color: number[] = [...scene.clear, 1];
  return fragments.map((f, i) => {
    const out = outputs[i];
    const discarded = out === null;
    const passed = !discarded && (scene.depth === "always" || f.depth < stored);
    const storedBefore = stored;
    const before = color;
    const output = out ? [out[0] ?? 0, out[1] ?? 0, out[2] ?? 0, out[3] ?? 0] : null;
    if (passed) {
      if (scene.depthWrite) stored = f.depth;
      if (output) color = mixColor(scene.blend, output, color);
    }
    return { triangle: f.triangle, depth: f.depth, front: f.front, passed, discarded, storedBefore, storedAfter: stored, output, before, after: color };
  });
}

export interface Totals {
  readonly vertices: number;
  readonly triangles: number;
  readonly kept: number;
  readonly culled: number;
  readonly empty: number;
  readonly fragments: number;
  readonly passed: number;
  readonly written: number;
}

export function frameTotals(raster: Raster | null, capture: Capture | null, scene: ResolvedScene, meshVertices: number): Totals {
  let kept = 0;
  let culled = 0;
  let empty = 0;
  let fragments = 0;
  const n = raster?.triangles ?? 0;
  for (let i = 0; i < n; i++) {
    const f = raster!.front[i]!;
    const b = raster!.back[i]!;
    const shown = (visibleSide(scene.cull, true) ? f : 0) + (visibleSide(scene.cull, false) ? b : 0);
    fragments += shown;
    if (shown > 0) kept++;
    else if (f + b > 0) culled++;
    else empty++;
  }
  let passed = 0;
  let written = 0;
  for (const v of capture?.stencil ?? []) {
    passed += v;
    if (v > 0) written++;
  }
  return { vertices: meshVertices * scene.instances, triangles: n * scene.instances, kept, culled, empty, fragments, passed, written };
}

export function viewDepth(depth: number, near: number, far: number): number {
  return (near * far) / Math.max(1e-6, far - depth * (far - near));
}
