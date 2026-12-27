import { count, num, plural, vec } from "../text.ts";
import type { ResolvedScene } from "../preset.ts";
import type { Capture, Probe, Raster } from "../probe.ts";
import { columns, type Row } from "../readout.ts";
import { ATTRIBUTES, FLOATS_PER_VERTEX } from "../scene.ts";
import type { StageOutput } from "../vertex-stage.ts";
import { components } from "../wgsl-shape.ts";
import type { Step, Totals } from "./pixel.ts";

export type StageId = "input" | "vertex" | "primitive" | "raster" | "fragment" | "depth" | "blend" | "target" | "compute";

export interface StageInfo {
  readonly id: StageId;
  readonly name: string;
  readonly title: string;
}

export const STAGES: readonly StageInfo[] = [
  { id: "input", name: "Input", title: "Input assembly" },
  { id: "vertex", name: "Vertex", title: "Vertex shader" },
  { id: "primitive", name: "Primitive", title: "Primitive assembly and clipping" },
  { id: "raster", name: "Raster", title: "Rasterization" },
  { id: "fragment", name: "Fragment", title: "Fragment shader" },
  { id: "depth", name: "Depth", title: "Depth and stencil tests" },
  { id: "blend", name: "Blend", title: "Blending" },
  { id: "target", name: "Target", title: "Render target" },
  { id: "compute", name: "Compute", title: "Compute shader" },
];

export interface PipelineRead {
  readonly probe: Probe;
  readonly capture: Capture;
  readonly raster: Raster | null;
  readonly steps: readonly Step[];
  readonly trail: Step | null;
  readonly varyings: readonly ArrayLike<number>[];
  readonly totals: Totals;
  readonly outputs: readonly StageOutput[];
  readonly corners: readonly (readonly Float32Array[])[];
}

export function depthLabel(s: ResolvedScene): string {
  if (s.depth === "always") return "always";
  return s.depthWrite ? "less, write" : "less, no write";
}

function size(type: string): number {
  return components(type)?.count ?? 1;
}

export function frameLine(id: StageId, r: PipelineRead): string {
  const t = r.totals;
  const s = r.probe.program.scene;
  switch (id) {
    case "input":
    case "vertex":
      return plural(t.vertices, "vertex", "vertices");
    case "primitive":
      return `${plural(t.triangles, "triangle", "triangles")}, ${count(t.kept)} kept, ${count(t.culled)} culled`;
    case "raster":
    case "fragment":
      return plural(t.fragments, "fragment", "fragments");
    case "depth":
      return `${count(t.passed)} passed, ${count(Math.max(0, t.fragments - t.passed))} failed`;
    case "blend":
      return `${plural(t.passed, "fragment", "fragments")} into ${plural(t.written, "pixel", "pixels")}`;
    case "target":
      return `${r.capture.width} x ${r.capture.height}, ${r.probe.program.format}`;
    case "compute": {
      const c = s.compute;
      const wg = r.probe.program.entries.workgroupSize;
      if (!c || !r.probe.program.compute) return "no compute pass";
      return `${c.dispatch.join(" x ")} workgroups${wg ? ` of ${wg.join(" x ")}` : ""}`;
    }
  }
}

export function leadLine(id: StageId, r: PipelineRead): string {
  const s = r.probe.program.scene;
  const tri = r.trail?.triangle ?? -1;
  if (id === "depth") return s.depth === "always" ? "Compare always, every fragment passes" : `Compare less${s.depthWrite ? ", store the depth on pass" : ", nothing stored"}`;
  if (id === "blend") return s.blend === "off" ? "Off, the new colour replaces the stored one" : s.blend === "alpha" ? "Alpha, new x alpha + stored x (1 - alpha)" : "Add, new + stored";
  if (id === "target") return `Pixel ${r.probe.pick?.join(", ") ?? "-"}`;
  if (id === "compute") return r.probe.program.compute ? `Writes a ${s.compute!.texture.join(" x ")} storage texture that the draw samples` : "Only the compute section's frame has one";
  if (tri < 0) return "No triangle covers the picked pixel";
  if (id === "primitive") return `Triangle ${tri} is ${r.trail!.front ? "front" : "back"}-facing, cull mode ${s.cull}`;
  if (id === "raster" || id === "fragment") return `Pixel ${r.probe.pick?.join(", ")}, triangle ${tri}`;
  return `Triangle ${tri}, vertices ${tri * 3} to ${tri * 3 + 2}`;
}

const WIDE = [22, 18, 9];

const LESS = new Set(["normal"]);

function attributes(narrow: boolean): (typeof ATTRIBUTES)[number][] {
  return ATTRIBUTES.filter((a) => !narrow || !LESS.has(a.name));
}

function vertexRows(r: PipelineRead, tri: number, narrow: boolean): Row[] {
  const data = r.probe.vertexData;
  const shown = attributes(narrow);
  const rows: Row[] = [{ text: columns(shown.map((a) => a.name), [18, 18, 12]), quiet: true }];
  for (let k = 0; k < 3; k++) {
    const base = (tri * 3 + k) * FLOATS_PER_VERTEX;
    rows.push({ label: String(tri * 3 + k), text: columns(shown.map((a) => vec(data.subarray(base + a.offset, base + a.offset + a.size), a.size)), [18, 18, 12]) });
  }
  return rows;
}

function outputRows(r: PipelineRead, tri: number, narrow: boolean): Row[] {
  if (!r.corners.length) return [{ text: "This vertex shader can't be run on its own" }];
  const shown = r.outputs.slice(0, narrow ? 1 : 3);
  const rows: Row[] = [{ text: columns(shown.map((o) => o.name), WIDE), quiet: true }];
  r.corners.forEach((c, k) => rows.push({ label: String(tri * 3 + k), text: columns(shown.map((o) => vec(c[r.outputs.indexOf(o)] ?? [], size(o.type))), WIDE) }));
  return rows;
}

function varyingRows(r: PipelineRead): Row[] {
  return (r.raster?.varyings ?? []).slice(0, 4).map((v, i) => ({ label: v.name, text: vec(r.varyings[i] ?? [], size(v.type)) }));
}

function stepRows(r: PipelineRead, id: "depth" | "blend"): Row[] {
  if (!r.steps.length) return [];
  const rows: Row[] = [{ label: "triangle", text: id === "depth" ? columns(["depth", "stored", "result"], [8, 8, 6]) : columns(["new colour", ""], [24]), quiet: true }];
  for (const s of r.steps.slice(0, 5)) {
    if (id === "depth") rows.push({ label: String(s.triangle), text: columns([num(s.depth, 4), num(s.storedBefore, 4), s.passed ? "passed" : "failed"], [8, 8, 6]), color: s.output, ...(s.passed ? {} : { tone: "bad" as const }) });
    else if (s.passed) rows.push({ label: String(s.triangle), text: s.output ? vec(s.output, 4) : "-", color: s.output });
  }
  return rows;
}

export function pixelColor(r: PipelineRead): number[] | null {
  const p = r.probe.pick;
  if (!p) return null;
  const i = (p[1] * r.capture.width + p[0]) * 4;
  return [...r.capture.color.subarray(i, i + 4)].map((v) => v / 255);
}

export function pickedRows(id: StageId, r: PipelineRead, narrow: boolean): Row[] {
  const tri = r.trail?.triangle ?? -1;
  const color = pixelColor(r);
  if (id === "target" && color) {
    return [
      { label: "stored", text: color.map((v) => String(Math.round(v * 255)).padStart(3)).join(" "), color },
      { label: "as numbers", text: vec(color, 4) },
      { label: "fragments", text: `${r.steps.filter((s) => s.passed).length} of ${r.steps.length} written` },
    ];
  }
  if (id === "depth" || id === "blend") return stepRows(r, id);
  if (tri < 0 || id === "compute") return [];
  if (id === "input") return vertexRows(r, tri, narrow);
  if (id === "vertex") return outputRows(r, tri, narrow);
  if (id === "primitive") {
    const at = r.outputs.findIndex((o) => o.builtin === "position");
    const rows: Row[] = [{ text: columns(["x / w", "y / w", "z / w", "w"], narrow ? [7, 7, 7] : [9, 9, 9]), quiet: true }];
    r.corners.forEach((c, k) => {
      const p = c[at] ?? new Float32Array(4);
      const w = p[3] || 1;
      rows.push({ label: String(tri * 3 + k), text: columns([num(p[0]! / w), num(p[1]! / w), num(p[2]! / w, 3), num(p[3]!)], narrow ? [7, 7, 7] : [9, 9, 9]) });
    });
    return rows;
  }
  if (id === "raster") return [{ label: "depth", text: num(r.trail!.depth, 4) }, ...varyingRows(r)];
  return [...varyingRows(r), { label: "output", text: r.trail?.output ? vec(r.trail.output, 4) : "-", color: r.trail?.output ?? null }];
}

export function timeLine(r: PipelineRead): string {
  const g = r.capture.gpuMs;
  if (!g) return "GPU time not measured on this GPU";
  const render = g.render === null ? "" : `render pass ${num(g.render, 3)} ms`;
  const compute = r.probe.program.compute && g.compute !== null ? `, compute pass ${num(g.compute, 3)} ms` : "";
  return `GPU ${render}${compute}. Pipeline built in ${num(r.probe.program.buildMs, 1)} ms`;
}
