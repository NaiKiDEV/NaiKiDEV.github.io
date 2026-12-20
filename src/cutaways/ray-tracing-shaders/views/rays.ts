import "./rays.css";
import { BUFFER, TEXTURE, STAGE, mapped, staging } from "../../shaders/gpu";
import { el, num, swatch, vec, type InspectorContext, type InspectorView } from "../../shaders/inspector";
import type { ShaderPreset } from "../../shaders/preset";
import type { Probe } from "../../shaders/probe";
import type { Program } from "../../shaders/program";
import { UNIFORM_SIZE, packFrame } from "../../shaders/scene";
import { TEXTURE as TRACE_SIZE, sceneModel, type SceneModel } from "../scene";
import { TRAVERSAL_PROBE } from "../shaders";

const CAPACITY = 4096;
const NONE = 0xffffffff;
const ROWS = 4;

const SHADER_NAMES: Record<number, string> = { 1: "closest-hit", 2: "any-hit", 3: "intersection", 4: "miss", 5: "shadow miss" };
const DECISIONS = ["ignore", "accept", "accept and end search"];
const FLAG_NAMES: [number, string][] = [
  [0x01, "force opaque"],
  [0x02, "force non-opaque"],
  [0x04, "accept first hit and end search"],
  [0x08, "skip closest-hit"],
];

interface Tool {
  readonly pipeline: GPUComputePipeline;
  readonly layout: GPUBindGroupLayout;
}

interface Call {
  readonly shader: number;
  readonly decision: number;
  readonly instance: number;
  readonly primitive: number;
}

interface Test {
  readonly instance: number;
  readonly primitive: number;
  readonly hit: boolean;
}

interface TracedRay {
  readonly flags: number;
  readonly mask: number;
  readonly contribution: number;
  readonly multiplier: number;
  readonly miss: number;
  readonly origin: number[];
  readonly direction: number[];
  readonly tMin: number;
  tMax: number;
  readonly boxes: Map<number, Map<number, boolean>>;
  readonly tests: Test[];
  readonly reports: Test[];
  readonly calls: Call[];
  end: { hit: boolean; instance: number; primitive: number; t: number; group: number } | null;
}

interface Result {
  readonly launch: readonly [number, number];
  readonly rays: TracedRay[];
  readonly overflow: boolean;
  readonly color: readonly number[];
  readonly gpuMs: number | null;
}

const tools = new WeakMap<Program, Promise<Tool | null>>();

function probeSource(program: Program): string | null {
  const lines = program.source.code.split("\n");
  const parts: string[] = [];
  let swapped = false;
  for (const f of program.source.files) {
    if (f.id === "traversal") {
      parts.push(TRAVERSAL_PROBE);
      swapped = true;
    } else parts.push(lines.slice(f.start - 1, f.start - 1 + f.lines).join("\n"));
  }
  return swapped ? parts.join("\n") : null;
}

async function buildTool(probe: Probe): Promise<Tool | null> {
  const code = probeSource(probe.program);
  if (!code) return null;
  const { device, scene } = probe;
  const module = device.createShaderModule({ code });
  const info = await module.getCompilationInfo();
  if (info.messages.some((m) => m.type === "error")) return null;
  const layout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: STAGE.COMPUTE, buffer: { type: "storage" } }] });
  device.pushErrorScope("validation");
  try {
    const pipeline = await device.createComputePipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [scene.g0Layout, scene.g1Layout, scene.emptyLayout, layout] }),
      compute: { module, entryPoint: "probe_main" },
    });
    const err = await device.popErrorScope();
    return err ? null : { pipeline, layout };
  } catch {
    await device.popErrorScope();
    return null;
  }
}

function tool(probe: Probe): Promise<Tool | null> {
  let t = tools.get(probe.program);
  if (!t) {
    t = buildTool(probe);
    tools.set(probe.program, t);
  }
  return t;
}

async function trace(probe: Probe, launch: readonly [number, number]): Promise<Omit<Result, "gpuMs"> | null> {
  const t = await tool(probe);
  const cells = probe.scene.cells;
  if (!t || !cells) return null;
  const { device, scene } = probe;
  const uniform = probe.buffer(UNIFORM_SIZE, BUFFER.UNIFORM | BUFFER.COPY_DST);
  device.queue.writeBuffer(uniform, 0, packFrame(probe.frame) as Float32Array<ArrayBuffer>);
  const groups = scene.groups(uniform);
  const target = device.createTexture({ size: [TRACE_SIZE[0], TRACE_SIZE[1]], format: "rgba8unorm", usage: TEXTURE.STORAGE_BINDING | TEXTURE.COPY_SRC });
  try {
    const g1 = device.createBindGroup({
      layout: scene.g1Layout,
      entries: [
        { binding: 0, resource: target.createView() },
        { binding: 1, resource: { buffer: cells } },
      ],
    });
    const size = 16 + CAPACITY * 32;
    const log = probe.buffer(size, BUFFER.STORAGE | BUFFER.COPY_DST | BUFFER.COPY_SRC);
    device.queue.writeBuffer(log, 0, new Uint32Array([launch[0], launch[1], 0, CAPACITY]));
    const g3 = device.createBindGroup({ layout: t.layout, entries: [{ binding: 0, resource: { buffer: log } }] });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(t.pipeline);
    pass.setBindGroup(0, groups.g0);
    pass.setBindGroup(1, g1);
    pass.setBindGroup(2, groups.empty);
    pass.setBindGroup(3, g3);
    pass.dispatchWorkgroups(1);
    pass.end();
    const logOut = staging(device, size);
    const pixelOut = staging(device, 256);
    encoder.copyBufferToBuffer(log, 0, logOut, 0, size);
    encoder.copyTextureToBuffer({ texture: target, origin: [launch[0], launch[1]] }, { buffer: pixelOut, bytesPerRow: 256 }, [1, 1]);
    device.queue.submit([encoder.finish()]);
    const [raw, pixel] = await Promise.all([mapped(logOut), mapped(pixelOut)]);
    const u = new Uint32Array(raw);
    const f = new Float32Array(raw);
    const total = u[2]!;
    const rays: TracedRay[] = [];
    let ray: TracedRay | null = null;
    for (let i = 0; i < Math.min(total, CAPACITY); i++) {
      const o = 4 + i * 8;
      const kind = u[o]!;
      const a = u[o + 1]!;
      const b = u[o + 2]!;
      const c = u[o + 3]!;
      const v = [f[o + 4]!, f[o + 5]!, f[o + 6]!, f[o + 7]!];
      if (kind === 1) {
        ray = { flags: a, mask: b, contribution: c & 0xff, multiplier: (c >> 8) & 0xff, miss: c >>> 16, origin: v.slice(0, 3), tMin: v[3]!, direction: [0, 0, 0], tMax: 0, boxes: new Map(), tests: [], reports: [], calls: [], end: null };
        rays.push(ray);
        continue;
      }
      if (!ray) continue;
      if (kind === 2) {
        ray.direction.splice(0, 3, v[0]!, v[1]!, v[2]!);
        ray.tMax = v[3]!;
      } else if (kind === 3) {
        const key = b === NONE ? -1 : b;
        let m = ray.boxes.get(key);
        if (!m) ray.boxes.set(key, (m = new Map()));
        m.set(a, (m.get(a) ?? false) || c === 1);
      } else if (kind === 4) ray.tests.push({ instance: a, primitive: b, hit: c === 1 });
      else if (kind === 8) ray.reports.push({ instance: a, primitive: b, hit: c === 1 });
      else if (kind === 5) ray.calls.push({ shader: a & 0xff, decision: a >>> 8, instance: b, primitive: c });
      else if (kind === 7) ray.end = { hit: a === 1, instance: b, primitive: c, t: v[0]!, group: Math.round(v[1]!) };
    }
    const px = new Uint8Array(pixel);
    return { launch, rays, overflow: total > CAPACITY, color: [px[0]! / 255, px[1]! / 255, px[2]! / 255, px[3]! / 255] };
  } finally {
    target.destroy();
  }
}

function rayType(r: TracedRay): string {
  return r.contribution === 0 ? "shading" : r.contribution === 1 ? "shadow" : `type ${r.contribution}`;
}

function flagText(flags: number): string {
  const names = FLAG_NAMES.filter(([bit]) => flags & bit).map(([, name]) => name);
  const known = FLAG_NAMES.reduce((s, [bit]) => s | bit, 0);
  if (flags & ~known) names.push(`0x${(flags & ~known).toString(16)}`);
  return names.length ? names.join(", ") : "none";
}

function shaderText(r: TracedRay): string {
  const order: string[] = [];
  const counts = new Map<string, number>();
  for (const c of r.calls) {
    const name = SHADER_NAMES[c.shader] ?? `shader ${c.shader}`;
    if (!counts.has(name)) order.push(name);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  if (!order.length) return "none";
  const ignored = r.calls.filter((c) => c.shader === 2 && c.decision === 0).length;
  return order
    .map((n) => {
      if (n === "any-hit") return `any-hit ${counts.get(n)}${ignored ? ` (${ignored} ignored)` : ""}`;
      return n === "intersection" ? `${n} ${counts.get(n)}` : n;
    })
    .join(", ");
}

function boxCount(r: TracedRay): number {
  let n = 0;
  for (const m of r.boxes.values()) n += m.size;
  return n;
}

interface Layout {
  readonly levels: number;
  readonly units: number;
  readonly cells: { node: number; depth: number; x: number; w: number; leaf: boolean }[];
  readonly prims: { x: number; primitive: number }[];
}

function layoutTree(model: SceneModel, root: number, primitiveOf: (node: number, i: number) => number): Layout {
  const cells: Layout["cells"] = [];
  const prims: Layout["prims"] = [];
  let levels = 0;
  const walk = (index: number, depth: number, x: number): number => {
    const n = model.nodes[index]!;
    levels = Math.max(levels, depth + 1);
    if (n.count > 0) {
      cells.push({ node: index, depth, x, w: n.count, leaf: true });
      for (let i = 0; i < n.count; i++) prims.push({ x: x + i, primitive: primitiveOf(index, i) });
      return n.count;
    }
    const left = walk(n.first, depth + 1, x);
    const right = walk(n.first + 1, depth + 1, x + left);
    cells.push({ node: index, depth, x, w: left + right, leaf: false });
    return left + right;
  };
  const units = walk(root, 0, 0);
  return { levels, units, cells, prims };
}

export function raysView(): InspectorView {
  const model = sceneModel();
  let ctx: InspectorContext | null = null;
  let last: Result | null = null;
  let selected = 0;
  let wanted = 0;
  const hinted = new Set<string>();

  const root = el("div", "rtv");
  const head = el("p", "rtv-head");
  const launchOut = el("span", "rtv-launch", "Launch index -");
  const outLabel = el("span", "rtv-out-label", "Output");
  const outValue = el("span", "rtv-out");
  head.append(launchOut, outLabel, outValue);

  const table = el("div", "rtv-table");
  const th = el("div", "rtv-row rtv-th");
  for (const h of ["Ray", "Boxes", "Triangles", "Shaders", "Result"]) th.append(el("span", "", h));
  table.append(th);
  const rows: { root: HTMLElement; name: HTMLButtonElement; boxes: HTMLElement; tris: HTMLElement; shaders: HTMLElement; result: HTMLElement }[] = [];
  for (let i = 0; i < ROWS; i++) {
    const r = el("div", "rtv-row rtv-ray");
    const name = el("button", "rtv-name", "-");
    name.type = "button";
    name.setAttribute("aria-pressed", "false");
    name.addEventListener("click", () => {
      if (!last || i >= last.rays.length) return;
      selected = i;
      wanted = i;
      paint();
      ctx?.announce(`Ray ${i + 1} selected`);
    });
    const boxes = el("span", "rtv-num");
    const tris = el("span", "rtv-num");
    const shaders = el("span", "rtv-txt");
    const result = el("span", "rtv-txt");
    r.append(name, boxes, tris, shaders, result);
    table.append(r);
    rows.push({ root: r, name, boxes, tris, shaders, result });
  }

  const detail = el("div", "rtv-detail");
  const detailLine = (label: string): HTMLElement => {
    const p = el("p", "rtv-dl");
    const v = el("span", "rtv-dv");
    p.append(el("span", "rtv-dk", label), v);
    detail.append(p);
    return v;
  };
  const flagsOut = detailLine("Flags");
  const groupOut = detailLine("Hit group");
  const rayOut = detailLine("Ray");

  const trees = el("div", "rtv-trees");
  trees.setAttribute("aria-hidden", "true");
  interface TreeRow {
    readonly key: number;
    readonly root: HTMLElement;
    readonly canvas: HTMLCanvasElement;
    readonly layout: Layout;
  }
  const treeRows: TreeRow[] = [];
  const addTree = (key: number, label: string, layout: Layout, cls: string): void => {
    const r = el("div", `rtv-tree ${cls}`);
    r.dataset.key = String(key);
    const canvas = el("canvas", "rtv-canvas");
    r.append(el("span", "rtv-tree-label", label), canvas);
    trees.append(r);
    treeRows.push({ key, root: r, canvas, layout });
  };
  addTree(-1, "Top level", layoutTree(model, 0, (n) => model.nodes[n]!.first), "is-top");
  model.instances.forEach((inst, i) => {
    const blas = model.blases[inst.blas]!;
    addTree(i, `${i} ${inst.name}`, layoutTree(model, blas.root, (n, k) => model.nodes[n]!.first + k), blas.nodes.length > 1 ? "is-deep" : "is-flat");
  });

  const foot = el("div", "rtv-foot");
  const legend = el("p", "rtv-legend");
  for (const [cls, text] of [
    ["is-idle", "not tested"],
    ["is-miss", "missed"],
    ["is-hit", "hit"],
    ["is-final", "final hit"],
  ] as const) {
    const k = el("span", "rtv-key");
    k.append(el("span", `rtv-sw ${cls}`), el("span", "", text));
    legend.append(k);
  }
  const timeOut = el("p", "rtv-time");
  foot.append(legend, timeOut);

  root.append(head, table, detail, trees, foot);

  let colors: Record<string, string> | null = null;
  function palette(): Record<string, string> {
    if (colors) return colors;
    const cs = getComputedStyle(root);
    const v = (name: string, fallback: string): string => cs.getPropertyValue(name).trim() || fallback;
    colors = { idle: v("--line", "#2a2e33"), miss: v("--line-strong", "#464c53"), hit: v("--cw", "#4fd0ea"), final: v("--text", "#ece8df") };
    return colors;
  }

  function drawTree(row: TreeRow, ray: TracedRay | null): void {
    const { canvas, layout } = row;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const g = canvas.getContext("2d");
    if (!g) return;
    const c = palette();
    g.clearRect(0, 0, w, h);
    const bands = layout.levels + 1;
    const gap = Math.max(1, Math.round(dpr));
    const band = (h + gap) / bands;
    const unit = w / layout.units;
    const boxes = ray?.boxes.get(row.key);
    const fill = (x: number, y: number, cw: number, ch: number, color: string): void => {
      g.fillStyle = color;
      const x0 = Math.round(x);
      const x1 = Math.max(x0 + 1, Math.round(x + cw) - (cw * 1 > 3 * dpr ? gap : 0));
      g.fillRect(x0, Math.round(y), x1 - x0, Math.max(1, Math.round(ch)));
    };
    for (const cell of layout.cells) {
      const state = boxes?.get(cell.node);
      const color = state === undefined ? c.idle! : state ? c.hit! : c.miss!;
      fill(cell.x * unit, cell.depth * band, cell.w * unit, band - gap, color);
    }
    const y = (bands - 1) * band;
    for (const p of layout.prims) {
      let color = c.idle!;
      if (ray) {
        if (row.key === -1) {
          if (ray.boxes.has(p.primitive)) color = c.hit!;
          if (ray.end?.hit && ray.end.instance === p.primitive) color = c.final!;
        } else {
          const tested = ray.tests.filter((x) => x.instance === row.key && x.primitive === p.primitive);
          const called = ray.calls.some((x) => x.shader === 3 && x.instance === row.key && x.primitive === p.primitive);
          if (tested.length || called) color = c.miss!;
          if (tested.some((x) => x.hit) || ray.reports.some((x) => x.hit && x.instance === row.key && x.primitive === p.primitive)) color = c.hit!;
          if (ray.end?.hit && ray.end.instance === row.key && ray.end.primitive === p.primitive) color = c.final!;
        }
      }
      fill(p.x * unit, y, unit, band - gap, color);
    }
  }

  function resultText(r: TracedRay): string {
    if (!r.end) return "-";
    if (!r.end.hit) return "no hit";
    const blas = model.blases[model.instances[r.end.instance]?.blas ?? 0];
    const prim = blas?.kind === "boxes" ? `box ${r.end.primitive}` : `triangle ${r.end.primitive}`;
    return `instance ${r.end.instance}, ${prim}, t ${num(r.end.t, 2)}`;
  }

  function paint(): void {
    const res = last;
    const pressed = (i: number): boolean => Boolean(res && i === selected && i < res.rays.length);
    rows.forEach((row, i) => {
      const r = res?.rays[i];
      row.name.textContent = r ? `${i + 1} ${rayType(r)}` : "-";
      row.name.disabled = !r;
      row.name.setAttribute("aria-pressed", String(pressed(i)));
      row.root.classList.toggle("is-selected", pressed(i));
      row.root.classList.toggle("is-hinted", Boolean(r && hinted.has(`ray:${rayType(r)}`)));
      row.boxes.textContent = r ? String(boxCount(r)) : "-";
      row.tris.textContent = r ? String(r.tests.length) : "-";
      row.shaders.textContent = r ? shaderText(r) : "-";
      row.result.textContent = r ? resultText(r) : "-";
    });
    table.classList.toggle("is-hinted-col", hinted.has("col:shaders"));
    if (!res) {
      launchOut.textContent = "Launch index -";
      outValue.replaceChildren("-");
      flagsOut.textContent = "-";
      groupOut.textContent = "-";
      rayOut.textContent = "-";
      timeOut.textContent = "GPU time -";
      for (const t of treeRows) drawTree(t, null);
      return;
    }
    const traced = res.overflow ? "too long to record in full" : res.rays.length === 1 ? "1 ray" : `${res.rays.length} rays`;
    launchOut.textContent = `Launch index ${res.launch[0]}, ${res.launch[1]} of ${TRACE_SIZE[0]} x ${TRACE_SIZE[1]}, ${traced}`;
    const wrap = el("span", "rtv-color");
    wrap.append(swatch(res.color), el("span", "", vec(res.color, 3, 2)));
    outValue.replaceChildren(wrap);
    const r = res.rays[selected];
    if (!r) {
      flagsOut.textContent = "-";
      groupOut.textContent = "-";
      rayOut.textContent = "-";
    } else {
      flagsOut.textContent = `${flagText(r.flags)}, mask 0x${r.mask.toString(16)}`;
      if (r.end?.hit) {
        const offset = model.instances[r.end.instance]?.hitGroupOffset ?? 0;
        groupOut.textContent = `${r.end.group} = ray type ${r.contribution} + ${r.multiplier} x geometry 0 + instance offset ${offset}`;
      } else groupOut.textContent = `none, miss shader ${r.miss}`;
      rayOut.textContent = `origin ${vec(r.origin, 3, 2)}, direction ${vec(r.direction, 3, 2)}, t ${num(r.tMin, 2)} to ${num(r.tMax, 2)}`;
    }
    timeOut.textContent = res.gpuMs === null ? "GPU time not measured on this GPU" : `GPU time for the whole image ${num(res.gpuMs, 2)} ms`;
    for (const t of treeRows) {
      t.root.classList.toggle("is-hinted", (t.key === -1 && hinted.has("as:top")) || (t.key >= 0 && hinted.has("as:bottom")));
      drawTree(t, r ?? null);
    }
  }

  function launchFor(probe: Probe): [number, number] | null {
    if (!probe.pick) return null;
    const [px, py] = probe.pick;
    const x = Math.min(TRACE_SIZE[0] - 1, Math.floor(((px + 0.5) / probe.width) * TRACE_SIZE[0]));
    const y = Math.min(TRACE_SIZE[1] - 1, Math.floor(((py + 0.5) / probe.height) * TRACE_SIZE[1]));
    return [x, y];
  }

  new ResizeObserver(() => {
    if (!last) return;
    const r = last.rays[selected] ?? null;
    for (const t of treeRows) drawTree(t, r);
  }).observe(trees);

  return {
    id: "rays",
    label: "Rays",
    mount(box, c) {
      ctx = c;
      box.append(root);
      paint();
    },
    apply(preset: ShaderPreset) {
      const ray = Number(preset.inspect?.ray ?? 1);
      wanted = Number.isFinite(ray) ? Math.max(0, Math.floor(ray) - 1) : 0;
      selected = wanted;
      paint();
    },
    async inspect(probe) {
      const launch = launchFor(probe);
      if (!launch) {
        last = null;
        paint();
        return;
      }
      const [traced, capture] = await Promise.all([trace(probe, launch), probe.capture(3)]);
      if (!traced) {
        last = { launch, rays: [], overflow: false, color: [0, 0, 0, 0], gpuMs: capture.gpuMs?.compute ?? null };
        paint();
        flagsOut.textContent = "This code can't be traced for inspection.";
        return;
      }
      last = { ...traced, gpuMs: capture.gpuMs?.compute ?? null };
      selected = Math.min(wanted, Math.max(0, traced.rays.length - 1));
      paint();
    },
    clear() {
      last = null;
      paint();
    },
    focus(ids, on) {
      for (const id of ids) {
        if (!/^(as|ray|col):/.test(id)) continue;
        if (on) hinted.add(id);
        else hinted.delete(id);
      }
      paint();
    },
  };
}

