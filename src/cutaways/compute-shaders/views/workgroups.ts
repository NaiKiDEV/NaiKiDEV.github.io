import "./workgroups.css";
import { BUFFER, STAGE, TEXTURE, mapped, staging, type Gpu } from "../../shaders/gpu";
import { count, el, num, swatch, vec, type InspectorContext, type InspectorView } from "../../shaders/inspector";
import type { ShaderPreset } from "../../shaders/preset";
import type { Probe } from "../../shaders/probe";
import { locate, type Program } from "../../shaders/program";
import { UNIFORM_SIZE, packFrame, type FrameValues, type Scene } from "../../shaders/scene";
import { values as inputValues, PARTICLE_FLOATS } from "../data";
import { HEADER, MAX_STEPS, instrument, workgroupSize, type Plan, type SharedVar } from "./instrument";

type V3 = [number, number, number];

type Storage = "texel" | "particle" | "count" | "sum" | "scan" | null;

interface Settings {
  readonly pick: "texel" | "bar" | null;
  readonly bars: { readonly count: number; readonly gap: number; readonly per: "group" | "invocation" };
  readonly select: V3;
  readonly storage: Storage;
  readonly time: boolean;
  readonly show: string;
}

interface Source {
  readonly gpu: Gpu;
  readonly scene: Scene;
  readonly program: Program;
  readonly frame: FrameValues;
  readonly pick: readonly [number, number] | null;
  readonly width: number;
  readonly height: number;
}

interface Ids {
  readonly gid: V3;
  readonly lid: V3;
  readonly wid: V3;
  readonly lix: number;
}

interface Step {
  readonly line: number;
  readonly base: number;
}

interface Run {
  readonly settings: Settings;
  readonly dispatch: V3;
  readonly size: V3 | null;
  readonly sel: V3;
  readonly texture: readonly [number, number];
  readonly plan: Plan | null;
  readonly ids: Ids | null;
  readonly steps: readonly Step[];
  readonly out: ArrayBuffer | null;
  readonly cells: ArrayBuffer;
  readonly texel: Uint8Array | null;
  readonly gpuMs: number | null;
}

interface Mirror {
  readonly plan: Plan;
  readonly pipeline: GPUComputePipeline | null;
}

const DEFAULTS: Settings = { pick: null, bars: { count: 1, gap: 0, per: "group" }, select: [0, 0, 0], storage: null, time: false, show: "workgroups" };
const TIMING_RUNS = 5;

const mirrors = new WeakMap<Program, Promise<Mirror | null>>();
const snapLayouts = new WeakMap<Scene, GPUBindGroupLayout>();

function readSettings(preset: ShaderPreset): Settings {
  const raw = (preset.inspect ?? {}) as Record<string, unknown>;
  const v3 = (x: unknown): V3 | null => (Array.isArray(x) && x.length === 3 && x.every((n) => typeof n === "number") ? [x[0], x[1], x[2]] : null);
  const bars = (raw.bars ?? {}) as Record<string, unknown>;
  const storage = raw.storage;
  return {
    pick: raw.pick === "texel" || raw.pick === "bar" ? raw.pick : null,
    bars: {
      count: typeof bars.count === "number" ? bars.count : 1,
      gap: typeof bars.gap === "number" ? bars.gap : 0,
      per: bars.per === "invocation" ? "invocation" : "group",
    },
    select: v3(raw.select) ?? [0, 0, 0],
    storage: storage === "texel" || storage === "particle" || storage === "count" || storage === "sum" || storage === "scan" ? storage : null,
    time: raw.time === true,
    show: typeof raw.show === "string" ? raw.show : "workgroups",
  };
}

function snapLayout(scene: Scene): GPUBindGroupLayout {
  let l = snapLayouts.get(scene);
  if (!l) {
    l = scene.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: STAGE.COMPUTE, buffer: { type: "uniform" } },
        { binding: 1, visibility: STAGE.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    snapLayouts.set(scene, l);
  }
  return l;
}

async function buildMirror(src: Source): Promise<Mirror | null> {
  const plan = instrument(src.program.source.code);
  if (!plan) return null;
  const device = src.gpu.device;
  device.pushErrorScope("validation");
  const module = device.createShaderModule({ code: plan.code });
  const info = await module.getCompilationInfo();
  const scoped = await device.popErrorScope();
  if (scoped || info.messages.some((m) => m.type === "error")) return { plan, pipeline: null };
  const layout = device.createPipelineLayout({ bindGroupLayouts: [src.scene.g0Layout, src.scene.g1Layout, src.scene.emptyLayout, snapLayout(src.scene)] });
  device.pushErrorScope("validation");
  try {
    const pipeline = await device.createComputePipelineAsync({ layout, compute: { module } });
    const err = await device.popErrorScope();
    return { plan, pipeline: err ? null : pipeline };
  } catch {
    await device.popErrorScope();
    return { plan, pipeline: null };
  }
}

function mirrorFor(src: Source): Promise<Mirror | null> {
  let m = mirrors.get(src.program);
  if (!m) {
    m = buildMirror(src).catch(() => null);
    mirrors.set(src.program, m);
  }
  return m;
}

function product(v: readonly number[]): number {
  return v.reduce((a, b) => a * b, 1);
}

function triple(v: readonly number[]): string {
  return `${v[0]}, ${v[1]}, ${v[2]}`;
}

function cross(v: readonly number[]): string {
  return v.join(" x ");
}

interface Grid {
  readonly cols: number;
  readonly rows: number;
  at(p: V3): [number, number];
  of(c: number, r: number): V3 | null;
}

function grid(n: V3): Grid {
  if (n[1] === 1 && n[2] === 1 && n[0] > 8) {
    const cols = 2 ** Math.ceil(Math.log2(Math.sqrt(n[0])));
    const rows = Math.ceil(n[0] / cols);
    return {
      cols,
      rows,
      at: (p) => [p[0] % cols, Math.floor(p[0] / cols)],
      of: (c, r) => (r * cols + c < n[0] ? [r * cols + c, 0, 0] : null),
    };
  }
  return {
    cols: n[0],
    rows: n[1] * n[2],
    at: (p) => [p[0], p[2] * n[1] + p[1]],
    of: (c, r) => (c < n[0] && r < n[1] * n[2] ? [c, r % n[1], Math.floor(r / n[1])] : null),
  };
}

function fit(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, rect.width, rect.height);
  return g;
}

function cellBox(width: number, height: number, cols: number, rows: number): { size: number; x0: number; y0: number } {
  const size = Math.max(2, Math.floor(Math.min(width / cols, height / rows)));
  return { size, x0: Math.floor((width - size * cols) / 2), y0: 0 };
}

const COLOR = {
  cell: "#3a4047",
  dim: "#24282c",
  edge: "#121416",
  pick: "#4fd0ea",
  text: "#ece8df",
  low: [34, 38, 43] as const,
  high: [79, 208, 234] as const,
};

function heat(t: number): string {
  const k = Math.max(0, Math.min(1, t));
  const c = COLOR.low.map((a, i) => Math.round(a + (COLOR.high[i]! - a) * k));
  return `rgb(${c[0]} ${c[1]} ${c[2]})`;
}

function rgb(r: number, g: number, b: number): string {
  const c = (x: number): number => Math.round(Math.max(0, Math.min(1, x)) * 255);
  return `rgb(${c(r)} ${c(g)} ${c(b)})`;
}

export function workgroupsView(): InspectorView {
  let ctx: InspectorContext | null = null;
  let settings: Settings = DEFAULTS;
  let sel: V3 = [0, 0, 0];
  let lastPick = "";
  let lastProgram: Program | null = null;
  let source: Source | null = null;
  let last: Run | null = null;
  let hover: { step: number; index: number } | null = null;
  let queue: Promise<void> = Promise.resolve();
  let seq = 0;
  const hinted = new Set<string>();

  const root = el("div", "cmp");

  const head = el("div", "cmp-head");
  const pair = (label: string, cls: string): HTMLElement => {
    const wrap = el("span", `cmp-pair ${cls}`);
    const v = el("span", "cmp-v");
    wrap.append(el("span", "cmp-k", label), v);
    head.append(wrap);
    return v;
  };
  const dispatchOut = pair("Dispatch", "is-dispatch");
  const sizeOut = pair("Workgroup size", "is-size");
  const totalOut = pair("Invocations", "is-total");
  const timeOut = pair("Compute pass", "is-time");
  const timePair = timeOut.parentElement!;

  const grids = el("div", "cmp-grids");
  const figure = (caption: string, block: string): { fig: HTMLElement; cap: HTMLElement; canvas: HTMLCanvasElement } => {
    const fig = el("div", "cmp-fig");
    fig.dataset.block = block;
    const cap = el("p", "cmp-cap", caption);
    const canvas = el("canvas", "cmp-canvas");
    canvas.tabIndex = 0;
    fig.append(cap, canvas);
    grids.append(fig);
    return { fig, cap, canvas };
  };
  const groupsFig = figure("Workgroups", "workgroups");
  const localFig = figure("Workgroup -", "invocations");
  groupsFig.canvas.setAttribute("aria-label", "Workgroups of the dispatch. Arrow keys move the selection.");
  localFig.canvas.setAttribute("aria-label", "Invocations of the selected workgroup. Arrow keys move the selection.");

  const ids = el("dl", "cmp-ids");
  ids.dataset.block = "ids";
  const idValue = (label: string): HTMLElement => {
    const dd = el("dd", "", "-");
    ids.append(el("dt", "", label), dd);
    return dd;
  };
  const gidOut = idValue("Global id");
  const lidOut = idValue("Local id");
  const widOut = idValue("Workgroup id");
  const lixOut = idValue("Local index");
  grids.append(ids);

  const mem = el("div", "cmp-block cmp-mem");
  mem.dataset.block = "memory";
  const memHead = el("p", "cmp-cap cmp-split");
  const memTitle = el("span", "", "Workgroup memory");
  const memVar = el("span", "cmp-var", "");
  memHead.append(memTitle, memVar);
  const memCanvas = el("canvas", "cmp-canvas cmp-mem-canvas");
  memCanvas.setAttribute("aria-hidden", "true");
  const memLine = el("p", "cmp-line", "-");
  mem.append(memHead, memCanvas, memLine);

  const store = el("div", "cmp-block cmp-store");
  store.dataset.block = "storage";
  const storeHead = el("p", "cmp-cap", "Storage");
  const storeA = el("p", "cmp-line");
  const storeB = el("p", "cmp-line");
  store.append(storeHead, storeA, storeB);

  root.append(head, grids, mem, store);

  const blocks = [groupsFig.fig, localFig.fig, ids, mem, store];

  function sizeOf(run: Run | null): V3 | null {
    return run?.size ?? null;
  }

  function texSize(src: Source): readonly [number, number] {
    const t = src.scene.computeTexture;
    return t ? [t.width, t.height] : [1, 1];
  }

  function fromPick(src: Source, size: V3 | null): V3 | null {
    if (!src.pick) return null;
    const [px, py] = src.pick;
    const w = src.width;
    const h = src.height;
    if (settings.pick === "texel") {
      const side = Math.min(w, h) * 0.92;
      const u = (px + 0.5 - (w - side) / 2) / side;
      const v = (py + 0.5 - (h - side) / 2) / side;
      if (Math.abs(u - 0.5) >= 0.5 || Math.abs(v - 0.5) >= 0.5) return null;
      const [tw, th] = texSize(src);
      return [Math.floor(u * tw), Math.floor(v * th), 0];
    }
    if (settings.pick === "bar") {
      const u = ((px + 0.5) / w - 0.08) / 0.84;
      if (Math.abs(u - 0.5) >= 0.5) return null;
      const bar = Math.floor(u * settings.bars.count);
      if (settings.bars.per === "invocation") return [bar, 0, 0];
      const sx = size?.[0] ?? 1;
      return [bar * sx + (sel[0] % sx), 0, 0];
    }
    return null;
  }

  function toPick(src: Source, size: V3 | null, s: V3): [number, number] | null {
    const w = src.width;
    const h = src.height;
    if (settings.pick === "texel") {
      const [tw, th] = texSize(src);
      if (s[0] >= tw || s[1] >= th || s[2] !== 0) return null;
      const side = Math.min(w, h) * 0.92;
      const x = (w - side) / 2 + ((s[0] + 0.5) / tw) * side;
      const y = (h - side) / 2 + ((s[1] + 0.5) / th) * side;
      return [x / w, y / h];
    }
    if (settings.pick === "bar") {
      const n = settings.bars.count;
      const bar = settings.bars.per === "invocation" ? s[0] : Math.floor(s[0] / (size?.[0] ?? 1));
      if (bar >= n) return null;
      return [0.08 + ((bar + (1 - settings.bars.gap) / 2) / n) * 0.84, 0.5];
    }
    return null;
  }

  function clamped(s: V3, dispatch: V3, size: V3 | null): V3 {
    const n = size ?? [1, 1, 1];
    return [0, 1, 2].map((i) => Math.max(0, Math.min(dispatch[i]! * n[i]! - 1, s[i]!))) as V3;
  }

  async function execute(src: Source, s: V3): Promise<Run | null> {
    const device = src.gpu.device;
    const scene = src.scene;
    const program = src.program;
    const compute = program.scene.compute;
    if (!compute || !program.compute || !scene.cells || !scene.computeTexture) return null;
    const size = workgroupSize(program.source.code);
    const wg: V3 = size ? [Math.floor(s[0] / size[0]), Math.floor(s[1] / size[1]), Math.floor(s[2] / size[2])] : [0, 0, 0];
    const mirror = await mirrorFor(src);
    const owned: { destroy(): void }[] = [];
    const buffer = (bytes: number, usage: number): GPUBuffer => {
      const b = device.createBuffer({ size: Math.max(16, Math.ceil(bytes / 16) * 16), usage });
      owned.push(b);
      return b;
    };
    try {
      const uniform = buffer(UNIFORM_SIZE, BUFFER.UNIFORM | BUFFER.COPY_DST);
      device.queue.writeBuffer(uniform, 0, packFrame(src.frame) as Float32Array<ArrayBuffer>);
      const cellBytes = scene.cellCount * 16;
      const cells = buffer(cellBytes, BUFFER.STORAGE | BUFFER.COPY_DST | BUFFER.COPY_SRC);
      const [tw, th] = [scene.computeTexture.width, scene.computeTexture.height];
      const tex = device.createTexture({ size: [tw, th], format: "rgba8unorm", usage: TEXTURE.STORAGE_BINDING | TEXTURE.COPY_SRC });
      owned.push(tex);
      const g0 = scene.groups(uniform).g0;
      const g1 = device.createBindGroup({
        layout: scene.g1Layout,
        entries: [
          { binding: 0, resource: tex.createView() },
          { binding: 1, resource: { buffer: cells } },
        ],
      });
      const encoder = device.createCommandEncoder();
      const plain = (timing?: GPUComputePassTimestampWrites): void => {
        const pass = encoder.beginComputePass(timing ? { timestampWrites: timing } : {});
        pass.setPipeline(program.compute!);
        pass.setBindGroup(0, g0);
        pass.setBindGroup(1, g1);
        pass.dispatchWorkgroups(compute.dispatch[0], compute.dispatch[1], compute.dispatch[2]);
        pass.end();
      };
      encoder.copyBufferToBuffer(scene.cells, 0, cells, 0, cellBytes);
      let timeRead: GPUBuffer | null = null;
      if (settings.time && src.gpu.timestamps) {
        const qs = device.createQuerySet({ type: "timestamp", count: TIMING_RUNS * 2 });
        owned.push(qs);
        for (let r = 0; r < TIMING_RUNS; r++) plain({ querySet: qs, beginningOfPassWriteIndex: r * 2, endOfPassWriteIndex: r * 2 + 1 });
        const resolved = buffer(TIMING_RUNS * 16, BUFFER.QUERY_RESOLVE | BUFFER.COPY_SRC);
        encoder.resolveQuerySet(qs, 0, TIMING_RUNS * 2, resolved, 0);
        timeRead = staging(device, TIMING_RUNS * 16);
        encoder.copyBufferToBuffer(resolved, 0, timeRead, 0, TIMING_RUNS * 16);
        encoder.copyBufferToBuffer(scene.cells, 0, cells, 0, cellBytes);
      }
      let outRead: GPUBuffer | null = null;
      let outBytes = 0;
      if (mirror?.pipeline) {
        const selBuf = buffer(32, BUFFER.UNIFORM | BUFFER.COPY_DST);
        device.queue.writeBuffer(selBuf, 0, new Uint32Array([s[0], s[1], s[2], 0, wg[0], wg[1], wg[2], 0]));
        outBytes = (HEADER + MAX_STEPS + MAX_STEPS * mirror.plan.total) * 16;
        const out = buffer(outBytes, BUFFER.STORAGE | BUFFER.COPY_SRC);
        const g3 = device.createBindGroup({
          layout: snapLayout(scene),
          entries: [
            { binding: 0, resource: { buffer: selBuf } },
            { binding: 1, resource: { buffer: out } },
          ],
        });
        const pass = encoder.beginComputePass();
        pass.setPipeline(mirror.pipeline);
        pass.setBindGroup(0, g0);
        pass.setBindGroup(1, g1);
        pass.setBindGroup(2, device.createBindGroup({ layout: scene.emptyLayout, entries: [] }));
        pass.setBindGroup(3, g3);
        pass.dispatchWorkgroups(compute.dispatch[0], compute.dispatch[1], compute.dispatch[2]);
        pass.end();
        outRead = staging(device, outBytes);
        encoder.copyBufferToBuffer(out, 0, outRead, 0, outBytes);
      } else plain();
      const cellRead = staging(device, cellBytes);
      encoder.copyBufferToBuffer(cells, 0, cellRead, 0, cellBytes);
      let texRead: GPUBuffer | null = null;
      if (settings.storage === "texel" && s[0] < tw && s[1] < th && s[2] === 0) {
        texRead = staging(device, 256);
        encoder.copyTextureToBuffer({ texture: tex, origin: [s[0], s[1]] }, { buffer: texRead, bytesPerRow: 256 }, [1, 1]);
      }
      device.queue.submit([encoder.finish()]);
      const [outData, cellData, texData, timeData] = await Promise.all([
        outRead ? mapped(outRead) : Promise.resolve(null),
        mapped(cellRead),
        texRead ? mapped(texRead) : Promise.resolve(null),
        timeRead ? mapped(timeRead) : Promise.resolve(null),
      ]);
      let ids: Ids | null = null;
      const steps: Step[] = [];
      if (outData) {
        const u = new Uint32Array(outData);
        if (u[3] === 1) ids = { gid: [u[0]!, u[1]!, u[2]!], lid: [u[4]!, u[5]!, u[6]!], lix: u[7]!, wid: [u[8]!, u[9]!, u[10]!] };
        for (let k = 0; k < MAX_STEPS; k++) {
          const at = (HEADER + k) * 4;
          if (u[at + 1] !== k + 1) break;
          steps.push({ line: locate(program.source, u[at]!).line, base: HEADER + MAX_STEPS + k * mirror!.plan.total });
        }
      }
      let gpuMs: number | null = null;
      if (timeData) {
        const q = new BigUint64Array(timeData);
        const spans: number[] = [];
        for (let r = 0; r < TIMING_RUNS; r++) {
          const a = q[r * 2]!;
          const b = q[r * 2 + 1]!;
          if (b >= a && a > 0n) spans.push(Number(b - a) / 1e6);
        }
        spans.sort((x, y) => x - y);
        gpuMs = spans.length ? spans[Math.floor(spans.length / 2)]! : null;
      }
      return {
        settings,
        dispatch: [compute.dispatch[0], compute.dispatch[1], compute.dispatch[2]],
        size,
        sel: s,
        texture: [tw, th],
        plan: mirror?.pipeline ? mirror.plan : null,
        ids,
        steps,
        out: outData,
        cells: cellData,
        texel: texData ? new Uint8Array(texData, 0, 4) : null,
        gpuMs,
      };
    } finally {
      for (const o of owned) o.destroy();
    }
  }

  function enqueue(src: Source, s: V3): Promise<void> {
    const id = ++seq;
    queue = queue
      .then(async () => {
        if (id !== seq) return;
        const run = await execute(src, s);
        if (id !== seq) return;
        last = run;
        paint();
      })
      .catch(() => undefined);
    return queue;
  }

  function select(next: V3, announce = true): void {
    const src = source;
    const size = sizeOf(last);
    if (!src || !last) return;
    sel = clamped(next, last.dispatch, size);
    hover = null;
    paintGrids(last, sel);
    const pick = settings.pick ? toPick(src, size, sel) : null;
    if (pick && ctx?.setPick) {
      ctx.setPick(pick);
    } else void enqueue(src, sel);
    if (announce) {
      const wg = size ? [0, 1, 2].map((i) => Math.floor(sel[i]! / size[i]!)) : [0, 0, 0];
      ctx?.announce(`Global id ${triple(sel)}, workgroup ${triple(wg)}`);
    }
  }

  function paintGrids(run: Run | null, s: V3): void {
    const size = run?.size ?? null;
    const dispatch = run?.dispatch ?? null;
    const g1 = fit(groupsFig.canvas);
    const g2 = fit(localFig.canvas);
    if (!run || !dispatch || !size) {
      localFig.cap.textContent = "Workgroup -";
      return;
    }
    const wg: V3 = [Math.floor(s[0] / size[0]), Math.floor(s[1] / size[1]), Math.floor(s[2] / size[2])];
    const local: V3 = [s[0] % size[0], s[1] % size[1], s[2] % size[2]];
    localFig.cap.textContent = `Workgroup ${triple(wg)}`;
    const texel = run.settings.pick === "texel";
    const [tw, th] = run.texture;
    if (g1) {
      const r = groupsFig.canvas.getBoundingClientRect();
      const gr = grid(dispatch);
      const box = cellBox(r.width, r.height, gr.cols, gr.rows);
      for (let row = 0; row < gr.rows; row++) {
        for (let col = 0; col < gr.cols; col++) {
          const p = gr.of(col, row);
          if (!p) continue;
          const on = p[0] === wg[0] && p[1] === wg[1] && p[2] === wg[2];
          g1.fillStyle = on ? COLOR.pick : COLOR.cell;
          const gap = box.size > 5 ? 1 : 0;
          g1.fillRect(box.x0 + col * box.size, box.y0 + row * box.size, box.size - gap, box.size - gap);
        }
      }
    }
    if (g2) {
      const r = localFig.canvas.getBoundingClientRect();
      const gr = grid(size);
      const box = cellBox(r.width, r.height, gr.cols, gr.rows);
      for (let row = 0; row < gr.rows; row++) {
        for (let col = 0; col < gr.cols; col++) {
          const p = gr.of(col, row);
          if (!p) continue;
          const on = p[0] === local[0] && p[1] === local[1] && p[2] === local[2];
          const gx = wg[0] * size[0] + p[0];
          const gy = wg[1] * size[1] + p[1];
          const outside = texel && (gx >= tw || gy >= th);
          g2.fillStyle = on ? COLOR.pick : outside ? COLOR.dim : COLOR.cell;
          const gap = box.size > 5 ? 1 : 0;
          g2.fillRect(box.x0 + col * box.size, box.y0 + row * box.size, box.size - gap, box.size - gap);
        }
      }
    }
  }

  function value(run: Run, v: SharedVar, step: Step, i: number): number[] {
    if (!run.out) return [0];
    const at = (step.base + v.offset + i) * 4;
    const out: number[] = [];
    const words = v.scalar === "f32" ? new Float32Array(run.out, at * 4, 4) : v.scalar === "i32" ? new Int32Array(run.out, at * 4, 4) : new Uint32Array(run.out, at * 4, 4);
    for (let k = 0; k < v.width; k++) out.push(words[k]!);
    return out;
  }

  function show(v: SharedVar, x: number[]): string {
    if (v.width === 1) return v.scalar === "f32" ? num(x[0]!, 3) : count(x[0]!);
    return vec(x, v.width, 2);
  }

  function indexText(v: SharedVar, i: number): string {
    if (!v.dims.length) return "";
    let rest = i;
    const parts: number[] = [];
    for (let k = v.dims.length - 1; k >= 0; k--) {
      parts.unshift(rest % v.dims[k]!);
      rest = Math.floor(rest / v.dims[k]!);
    }
    return parts.map((p) => `[${p}]`).join("");
  }

  interface MemShape {
    readonly mode: "strip" | "image";
    readonly cols: number;
    readonly rows: number;
    readonly cell: number;
    readonly rowH: number;
    readonly x0: number;
    readonly width: number;
  }

  function memShape(v: SharedVar, steps: number, width: number, height: number): MemShape {
    if (v.dims.length >= 2) {
      const cols = v.dims[v.dims.length - 1]!;
      const rows = Math.ceil(v.count / cols);
      const cell = Math.max(1, Math.floor(Math.min(height / rows, (width - (steps - 1) * 10) / steps / cols)));
      return { mode: "image", cols, rows, cell, rowH: 0, x0: 0, width };
    }
    const gap = steps > 12 ? 1 : 2;
    const rowH = Math.max(2, Math.min(14, Math.floor((height - (steps - 1) * gap) / steps)));
    return { mode: "strip", cols: v.count, rows: steps, cell: 0, rowH: rowH + gap, x0: 0, width };
  }

  function paintMemory(run: Run | null): void {
    const g = fit(memCanvas);
    if (!run) {
      memVar.textContent = "";
      memLine.replaceChildren(el("span", "", "-"));
      return;
    }
    if (!run.plan) {
      memVar.textContent = "";
      memLine.replaceChildren(el("span", "", "Workgroup memory can't be read back from this shader."));
      return;
    }
    const v = run.plan.vars[0];
    if (!v) {
      memVar.textContent = "";
      memLine.replaceChildren(el("span", "", run.plan.skipped.length ? "This shader's workgroup memory has a type the inspector can't read." : "This shader declares no workgroup memory."));
      return;
    }
    const type = `${v.atomic ? `atomic ${v.scalar}` : v.width > 1 ? `vec${v.width} ${v.scalar}` : v.scalar}`;
    memVar.textContent = `${v.name}, ${v.dims.length ? `${cross(v.dims)} x ` : ""}${type}`;
    if (!run.steps.length) {
      memLine.replaceChildren(el("span", "", "No barrier ran in the selected workgroup."));
      return;
    }
    const r = memCanvas.getBoundingClientRect();
    const steps = run.steps;
    const lix = run.ids?.lix ?? 0;
    const focusStep = hover?.step ?? steps.length - 1;
    const shape = memShape(v, steps.length, r.width, r.height);
    const size = run.size;
    const rows = v.dims[v.dims.length - 2] ?? 0;
    const border = shape.mode === "image" && size && shape.cols > size[0] && rows > size[1] && (shape.cols - size[0]) % 2 === 0 && (rows - size[1]) % 2 === 0 ? [(shape.cols - size[0]) / 2, (rows - size[1]) / 2] : null;
    const lid = run.ids?.lid ?? [0, 0, 0];
    const own = border ? (lid[1]! + border[1]!) * shape.cols + lid[0]! + border[0]! : lix;
    const focusIndex = hover?.index ?? Math.min(own, v.count - 1);
    if (g && v.dims.length > 0) {
      const colored = v.scalar === "f32" && v.width >= 3;
      const peaks = steps.map((st) => {
        let max = 0;
        if (!colored) for (let i = 0; i < v.count; i++) max = Math.max(max, Math.abs(value(run, v, st, i)[0]!));
        return max;
      });
      const colorOf = (x: number[], k: number): string => (colored ? rgb(x[0]!, x[1]!, x[2]!) : heat(peaks[k] ? Math.abs(x[0]!) / peaks[k]! : 0));
      steps.forEach((st, k) => {
        if (shape.mode === "image") {
          const left = k * (shape.cols * shape.cell + 10);
          for (let i = 0; i < v.count; i++) {
            g.fillStyle = colorOf(value(run, v, st, i), k);
            g.fillRect(left + (i % shape.cols) * shape.cell, Math.floor(i / shape.cols) * shape.cell, shape.cell, shape.cell);
          }
          if (border && size) {
            g.strokeStyle = COLOR.pick;
            g.lineWidth = 1;
            g.strokeRect(left + border[0]! * shape.cell + 0.5, border[1]! * shape.cell + 0.5, size[0] * shape.cell - 1, size[1] * shape.cell - 1);
          }
          if (k === focusStep) {
            g.strokeStyle = COLOR.text;
            g.lineWidth = 1;
            g.strokeRect(left + (focusIndex % shape.cols) * shape.cell + 0.5, Math.floor(focusIndex / shape.cols) * shape.cell + 0.5, shape.cell - 1, shape.cell - 1);
          }
        } else {
          const y = k * shape.rowH;
          const h = shape.rowH - (steps.length > 12 ? 1 : 2);
          for (let i = 0; i < v.count; i++) {
            const x0 = Math.floor((i * r.width) / v.count);
            const x1 = Math.floor(((i + 1) * r.width) / v.count);
            g.fillStyle = colorOf(value(run, v, st, i), k);
            g.fillRect(x0, y, Math.max(1, x1 - x0), h);
          }
          if (k === focusStep) {
            g.fillStyle = COLOR.text;
            g.fillRect(0, y + h, r.width, 1);
          }
        }
      });
      if (shape.mode === "strip") {
        const x = Math.floor(((focusIndex + 0.5) * r.width) / v.count);
        g.fillStyle = COLOR.text;
        g.fillRect(x, 0, 1, steps.length * shape.rowH);
      }
    }
    const st = steps[Math.min(focusStep, steps.length - 1)]!;
    const x = value(run, v, st, v.dims.length ? focusIndex : 0);
    const parts: (string | Node)[] = [`After barrier ${Math.min(focusStep, steps.length - 1) + 1} of ${steps.length}, line ${st.line}`, `${v.name}${indexText(v, v.dims.length ? focusIndex : 0)} = ${show(v, x)}`];
    if (v.scalar === "f32" && v.width >= 3) parts.push(swatch(x));
    memLine.replaceChildren(...parts.map((p) => (typeof p === "string" ? el("span", "", p) : p)));
  }

  function line(target: HTMLElement, ...cells: (string | Node)[]): void {
    target.replaceChildren(...cells.map((c) => (typeof c === "string" ? el("span", "", c) : c)));
  }

  function paintStorage(run: Run | null): void {
    if (!run || !run.settings.storage) {
      line(storeA, "-");
      line(storeB);
      return;
    }
    const s = run.sel;
    const size = run.size ?? [1, 1, 1];
    const block = product(size);
    const u = new Uint32Array(run.cells);
    const f = new Float32Array(run.cells);
    switch (run.settings.storage) {
      case "texel": {
        const [tw, th] = run.texture;
        if (s[0] >= tw || s[1] >= th) {
          line(storeA, `Global id ${triple(s)}`, `outside the ${tw} x ${th} texture`);
          line(storeB, "No texel was written for it.");
        } else if (run.texel) {
          const c = [...run.texel].map((x) => x / 255);
          line(storeA, `Texel ${s[0]}, ${s[1]}`, vec(c, 4, 2), swatch(c));
          line(storeB, `Storage texture, ${tw} x ${th} rgba8unorm`);
        }
        break;
      }
      case "particle": {
        const i = s[0];
        const at = i * PARTICLE_FLOATS;
        if (at + PARTICLE_FLOATS > f.length) {
          line(storeA, `Particle ${i}`, "outside the buffer");
          line(storeB);
          break;
        }
        line(storeA, `Particle ${i}`, `position ${vec(f.subarray(at, at + 3), 3, 2)}`, `age ${num(f[at + 3]!, 2)}`);
        line(storeB, "", `velocity ${vec(f.subarray(at + 4, at + 7), 3, 2)}`, `time ${num(f[at + 7]!, 2)}`);
        break;
      }
      case "count":
      case "sum": {
        const groups = run.dispatch[0];
        const w = Math.floor(s[0] / size[0]);
        const data = inputValues();
        let expected = block;
        if (run.settings.storage === "sum") {
          expected = 0;
          for (let i = w * block; i < (w + 1) * block && i < data.length; i++) expected += data[i]!;
        }
        line(storeA, `Workgroup ${w} stored ${count(u[w] ?? 0)}`, `expected ${count(expected)}`);
        const all: string[] = [];
        for (let k = 0; k < groups; k++) all.push(String(u[k] ?? 0));
        line(storeB, "All workgroups", all.join(" "));
        break;
      }
      case "scan": {
        const i = s[0];
        const data = inputValues();
        const start = Math.floor(i / block) * block;
        let expected = 0;
        for (let k = start; k <= i && k < data.length; k++) expected += data[k]!;
        line(storeA, `Element ${i} stored ${count(u[i] ?? 0)}`, `expected ${count(expected)}`);
        const ends: string[] = [];
        for (let k = 0; k < run.dispatch[0]; k++) ends.push(count(u[(k + 1) * block - 1] ?? 0));
        line(storeB, "Last element of each workgroup", ends.join(" "));
        break;
      }
    }
  }

  function paint(): void {
    const run = last;
    for (const b of blocks) b.classList.toggle("is-hinted", hinted.has(b.dataset.block ?? ""));
    timePair.classList.toggle("is-off", !(run?.settings.time ?? settings.time));
    if (!run) {
      dispatchOut.textContent = "-";
      sizeOut.textContent = "-";
      totalOut.textContent = "-";
      timeOut.textContent = "-";
      for (const o of [gidOut, lidOut, widOut, lixOut]) o.textContent = "-";
      paintGrids(null, sel);
      paintMemory(null);
      paintStorage(null);
      return;
    }
    dispatchOut.textContent = cross(run.dispatch);
    sizeOut.textContent = run.size ? cross(run.size) : "not read";
    totalOut.textContent = run.size ? count(product(run.dispatch) * product(run.size)) : "-";
    timeOut.textContent = run.gpuMs === null ? (source?.gpu.timestamps ? "-" : "not measured on this GPU") : `${num(run.gpuMs, 3)} ms`;
    const i = run.ids;
    gidOut.textContent = i ? triple(i.gid) : "-";
    lidOut.textContent = i ? triple(i.lid) : "-";
    widOut.textContent = i ? triple(i.wid) : "-";
    lixOut.textContent = i ? String(i.lix) : "-";
    paintGrids(run, run.sel);
    paintMemory(run);
    paintStorage(run);
  }

  function gridClick(canvas: HTMLCanvasElement, event: PointerEvent, which: "groups" | "local"): void {
    const run = last;
    const size = run?.size;
    if (!run || !size) return;
    const r = canvas.getBoundingClientRect();
    const n = which === "groups" ? run.dispatch : size;
    const gr = grid(n);
    const box = cellBox(r.width, r.height, gr.cols, gr.rows);
    const col = Math.floor((event.clientX - r.left - box.x0) / box.size);
    const row = Math.floor((event.clientY - r.top - box.y0) / box.size);
    if (col < 0 || row < 0 || col >= gr.cols || row >= gr.rows) return;
    const p = gr.of(col, row);
    if (!p) return;
    select(compose(which, p, size));
  }

  function compose(which: "groups" | "local", p: V3, size: V3): V3 {
    const wg: V3 = [Math.floor(sel[0] / size[0]), Math.floor(sel[1] / size[1]), Math.floor(sel[2] / size[2])];
    const local: V3 = [sel[0] % size[0], sel[1] % size[1], sel[2] % size[2]];
    const w = which === "groups" ? p : wg;
    const l = which === "local" ? p : local;
    return [w[0] * size[0] + l[0], w[1] * size[1] + l[1], w[2] * size[2] + l[2]];
  }

  function gridKey(event: KeyboardEvent, which: "groups" | "local"): void {
    const run = last;
    const size = run?.size;
    const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const d = step[event.key];
    if (!run || !size || !d) return;
    event.preventDefault();
    const n = which === "groups" ? run.dispatch : size;
    const gr = grid(n);
    const wg: V3 = [Math.floor(sel[0] / size[0]), Math.floor(sel[1] / size[1]), Math.floor(sel[2] / size[2])];
    const local: V3 = [sel[0] % size[0], sel[1] % size[1], sel[2] % size[2]];
    const [c, r] = gr.at(which === "groups" ? wg : local);
    const p = gr.of(Math.max(0, Math.min(gr.cols - 1, c + d[0])), Math.max(0, Math.min(gr.rows - 1, r + d[1])));
    if (p) select(compose(which, p, size));
  }

  groupsFig.canvas.addEventListener("pointerdown", (e) => gridClick(groupsFig.canvas, e, "groups"));
  localFig.canvas.addEventListener("pointerdown", (e) => gridClick(localFig.canvas, e, "local"));
  groupsFig.canvas.addEventListener("keydown", (e) => gridKey(e, "groups"));
  localFig.canvas.addEventListener("keydown", (e) => gridKey(e, "local"));

  memCanvas.addEventListener("pointermove", (event) => {
    const run = last;
    const v = run?.plan?.vars[0];
    if (!run || !v || !v.dims.length || !run.steps.length) return;
    const r = memCanvas.getBoundingClientRect();
    const shape = memShape(v, run.steps.length, r.width, r.height);
    const x = event.clientX - r.left;
    const y = event.clientY - r.top;
    let next: { step: number; index: number } | null = null;
    if (shape.mode === "image") {
      const span = shape.cols * shape.cell + 10;
      const step = Math.floor(x / span);
      const col = Math.floor((x - step * span) / shape.cell);
      const row = Math.floor(y / shape.cell);
      if (step < run.steps.length && col >= 0 && col < shape.cols && row >= 0 && row < shape.rows && row * shape.cols + col < v.count) next = { step, index: row * shape.cols + col };
    } else {
      const step = Math.floor(y / shape.rowH);
      const index = Math.floor((x / r.width) * v.count);
      if (step >= 0 && step < run.steps.length && index >= 0 && index < v.count) next = { step, index };
    }
    if (next?.step !== hover?.step || next?.index !== hover?.index) {
      hover = next;
      paintMemory(run);
    }
  });
  memCanvas.addEventListener("pointerleave", () => {
    if (!hover) return;
    hover = null;
    paintMemory(last);
  });

  function reveal(): void {
    const box = root.closest<HTMLElement>(".shd-inspect");
    if (!box || box.scrollHeight <= box.clientHeight + 1) return;
    const target = blocks.find((b) => b.dataset.block === settings.show) ?? groupsFig.fig;
    const top = target.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    box.scrollTop = Math.max(0, top - 6);
  }

  return {
    id: "workgroups",
    label: "Workgroups",
    mount(box, c) {
      ctx = c;
      box.append(root);
      paint();
    },
    apply(preset: ShaderPreset) {
      settings = readSettings(preset);
      sel = [...settings.select];
      lastPick = "";
      hover = null;
      timePair.classList.toggle("is-off", !settings.time);
      requestAnimationFrame(reveal);
    },
    async inspect(probe: Probe) {
      const src: Source = { gpu: probe.gpu, scene: probe.scene, program: probe.program, frame: probe.frame, pick: probe.pick, width: probe.width, height: probe.height };
      source = src;
      const compute = probe.program.scene.compute;
      const size = workgroupSize(probe.program.source.code);
      const key = probe.pick ? `${probe.pick[0]},${probe.pick[1]},${probe.width},${probe.height}` : "";
      const fresh = probe.program !== lastProgram;
      lastProgram = probe.program;
      if (settings.pick && (key !== lastPick || fresh)) {
        lastPick = key;
        const s = fromPick(src, size);
        if (s) sel = s;
      }
      const s = compute ? clamped(sel, [compute.dispatch[0], compute.dispatch[1], compute.dispatch[2]], size) : sel;
      await enqueue(src, s);
    },
    clear() {
      last = null;
      source = null;
      paint();
    },
    focus(list, on) {
      for (const id of list) {
        if (!blocks.some((b) => b.dataset.block === id)) continue;
        if (on) hinted.add(id);
        else hinted.delete(id);
      }
      for (const b of blocks) b.classList.toggle("is-hinted", hinted.has(b.dataset.block ?? ""));
    },
  };
}
