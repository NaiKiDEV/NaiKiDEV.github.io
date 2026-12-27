import type { Gpu } from "./gpu.ts";
import type { ResolvedScene } from "./preset.ts";
import { VERTEX_LAYOUT, type Scene } from "./scene.ts";

export const DEPTH_FORMAT: GPUTextureFormat = "depth24plus-stencil8";

export interface Message {
  readonly file: string | null;
  readonly line: number;
  readonly column: number;
  readonly text: string;
}

export interface Source {
  readonly code: string;
  readonly files: readonly { readonly id: string; readonly start: number; readonly lines: number }[];
}

export interface Program {
  readonly module: GPUShaderModule;
  readonly source: Source;
  readonly render: GPURenderPipeline | null;
  readonly compute: GPUComputePipeline | null;
  readonly scene: ResolvedScene;
  readonly format: GPUTextureFormat;
  readonly buildMs: number;
  readonly entries: Entries;
}

export interface Entries {
  readonly vertex: string | null;
  readonly fragment: string | null;
  readonly compute: string | null;
  readonly workgroupSize: readonly [number, number, number] | null;
}

export function assemble(files: readonly { id: string; code: string }[]): Source {
  let start = 1;
  const parts: string[] = [];
  const map: { id: string; start: number; lines: number }[] = [];
  for (const f of files) {
    const lines = f.code.split("\n").length;
    map.push({ id: f.id, start, lines });
    parts.push(f.code);
    start += lines;
  }
  return { code: parts.join("\n"), files: map };
}

export function locate(source: Source, line: number): { file: string | null; line: number } {
  for (const f of source.files) {
    if (line >= f.start && line < f.start + f.lines) return { file: f.id, line: line - f.start + 1 };
  }
  return { file: null, line };
}

export function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/\/\/[^\n]*/g, (m) => " ".repeat(m.length));
}

function entry(code: string, stage: string): string | null {
  const m = new RegExp(`@${stage}\\b[\\s\\S]*?\\bfn\\s+([A-Za-z_][A-Za-z0-9_]*)`).exec(code);
  return m ? m[1]! : null;
}

export function findEntries(code: string): Entries {
  const clean = stripComments(code);
  const compute = entry(clean, "compute");
  let workgroupSize: [number, number, number] | null = null;
  const at = clean.indexOf("@compute");
  if (at >= 0) {
    const m = /@workgroup_size\s*\(\s*(\d+)u?\s*(?:,\s*(\d+)u?\s*)?(?:,\s*(\d+)u?\s*)?,?\s*\)/.exec(clean.slice(Math.max(0, at - 200), at + 400));
    if (m) workgroupSize = [Number(m[1]), Number(m[2] ?? 1), Number(m[3] ?? 1)];
  }
  return { vertex: entry(clean, "vertex"), fragment: entry(clean, "fragment"), compute, workgroupSize };
}

export function blendState(mode: ResolvedScene["blend"]): GPUBlendState | undefined {
  if (mode === "alpha") {
    return {
      color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
      alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
    };
  }
  if (mode === "add") {
    return {
      color: { srcFactor: "one", dstFactor: "one", operation: "add" },
      alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
    };
  }
  return undefined;
}

export function depthStencil(scene: ResolvedScene): GPUDepthStencilState {
  const count: GPUStencilFaceState = { compare: "always", passOp: "increment-clamp", failOp: "keep", depthFailOp: "keep" };
  return {
    format: DEPTH_FORMAT,
    depthWriteEnabled: scene.depthWrite,
    depthCompare: scene.depth,
    stencilFront: count,
    stencilBack: count,
  };
}

export function renderDescriptor(scene: Scene, module: GPUShaderModule, settings: ResolvedScene, format: GPUTextureFormat): GPURenderPipelineDescriptor {
  return {
    layout: scene.renderLayout,
    vertex: { module, buffers: [VERTEX_LAYOUT] },
    fragment: { module, targets: [{ format, blend: blendState(settings.blend) }] },
    primitive: { topology: "triangle-list", cullMode: settings.cull, frontFace: "ccw" },
    depthStencil: depthStencil(settings),
  };
}

function pipelineMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/\s+/g, " ").trim();
}

export async function buildProgram(
  gpu: Gpu,
  scene: Scene,
  source: Source,
  settings: ResolvedScene,
): Promise<{ program: Program | null; errors: Message[] }> {
  const device = gpu.device;
  const started = performance.now();
  device.pushErrorScope("validation");
  const module = device.createShaderModule({ code: source.code });
  const info = await module.getCompilationInfo();
  const scoped = await device.popErrorScope();
  const errors: Message[] = [];
  for (const m of info.messages) {
    if (m.type !== "error") continue;
    const at = locate(source, m.lineNum);
    errors.push({ file: at.file, line: m.lineNum ? at.line : 0, column: m.linePos, text: m.message });
  }
  if (errors.length) return { program: null, errors };
  if (scoped && !errors.length) return { program: null, errors: [{ file: null, line: 0, column: 0, text: pipelineMessage(scoped.message) }] };

  const entries = findEntries(source.code);
  let render: GPURenderPipeline | null = null;
  let compute: GPUComputePipeline | null = null;
  try {
    if (entries.vertex || entries.fragment) {
      render = await device.createRenderPipelineAsync(renderDescriptor(scene, module, settings, gpu.format));
    }
    if (settings.compute && entries.compute) {
      compute = await device.createComputePipelineAsync({ layout: scene.computeLayout, compute: { module, entryPoint: entries.compute } });
    }
  } catch (error) {
    return { program: null, errors: [{ file: null, line: 0, column: 0, text: pipelineMessage(error) }] };
  }
  if (!render && !compute) {
    return { program: null, errors: [{ file: null, line: 0, column: 0, text: "The module has no entry point for this scene." }] };
  }
  return { program: { module, source, render, compute, scene: settings, format: gpu.format, buildMs: performance.now() - started, entries }, errors: [] };
}
