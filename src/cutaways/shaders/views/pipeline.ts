import { count, el, num, plural, swatch, vec, type InspectorContext, type InspectorView } from "../inspector.ts";
import type { BlendSetting, CullSetting, ResolvedScene, ShaderPreset } from "../preset.ts";
import type { Capture, Fragment, Probe, Raster, VertexRun } from "../probe.ts";
import { ATTRIBUTES, FLOATS_PER_VERTEX } from "../scene.ts";

type StageId = "input" | "vertex" | "primitive" | "raster" | "fragment" | "depth" | "blend" | "target" | "compute";

const STAGES: readonly { id: StageId; name: string; programmable: boolean }[] = [
  { id: "input", name: "Input assembly", programmable: false },
  { id: "vertex", name: "Vertex shader", programmable: true },
  { id: "primitive", name: "Primitive assembly and clipping", programmable: false },
  { id: "raster", name: "Rasterization", programmable: false },
  { id: "fragment", name: "Fragment shader", programmable: true },
  { id: "depth", name: "Depth and stencil tests", programmable: false },
  { id: "blend", name: "Blending", programmable: false },
  { id: "target", name: "Render target", programmable: false },
  { id: "compute", name: "Compute shader", programmable: true },
];

interface Row {
  readonly root: HTMLElement;
  readonly name: HTMLButtonElement;
  readonly setting: HTMLElement;
  readonly frame: HTMLElement;
  readonly picked: HTMLElement;
}

interface Result {
  readonly probe: Probe;
  readonly capture: Capture;
  readonly raster: Raster | null;
  readonly visible: readonly Fragment[];
  readonly trail: Fragment | null;
  readonly shaded: readonly Float32Array[] | null;
  readonly vertices: VertexRun | null;
}

const CULL_NEXT: Record<CullSetting, CullSetting> = { back: "front", front: "none", none: "back" };
const BLEND_NEXT: Record<BlendSetting, BlendSetting> = { off: "alpha", alpha: "add", add: "off" };

function depthLabel(s: ResolvedScene): string {
  if (s.depth === "always") return "always";
  return s.depthWrite ? "less, write" : "less, no write";
}

function blendLabel(b: BlendSetting): string {
  return b === "off" ? "off" : b === "alpha" ? "alpha" : "add";
}

function visibleSide(cull: CullSetting, front: boolean): boolean {
  return cull === "none" || (cull === "back" ? front : !front);
}

export function pipelineView(): InspectorView {
  let ctx: InspectorContext | null = null;
  let selected: StageId = "raster";
  const hinted = new Set<StageId>();
  let last: Result | null = null;
  const rows = new Map<StageId, Row>();
  const root = el("div", "shd-pipe");
  const head = el("div", "shd-pipe-row shd-pipe-head");
  for (const h of ["Stage", "Setting", "This frame", "Picked pixel"]) head.append(el("span", "", h));
  const list = el("div", "shd-pipe-rows");
  const detail = el("div", "shd-detail");
  const foot = el("dl", "shd-foot");
  const footValue = (label: string): HTMLElement => {
    const wrap = el("div");
    const dd = el("dd");
    wrap.append(el("dt", "", label), dd);
    foot.append(wrap);
    return dd;
  };
  const gpuTime = footValue("GPU time");
  const buildTime = footValue("Pipeline built in");
  root.append(head, list, detail, foot);

  for (const s of STAGES) {
    const r = el("div", "shd-pipe-row shd-stage");
    r.dataset.stage = s.id;
    if (s.programmable) r.dataset.programmable = "";
    const name = el("button", "shd-stage-name", s.name);
    name.type = "button";
    name.setAttribute("aria-pressed", "false");
    name.addEventListener("click", () => {
      selected = s.id;
      paint();
    });
    const toggles: Partial<Record<StageId, () => void>> = {
      primitive: () => ctx?.setScene({ cull: CULL_NEXT[ctx.scene().cull] }),
      depth: () => {
        const sc = ctx?.scene();
        if (!sc) return;
        if (sc.depth === "less" && sc.depthWrite) ctx?.setScene({ depth: "less", depthWrite: false });
        else if (sc.depth === "less") ctx?.setScene({ depth: "always", depthWrite: false });
        else ctx?.setScene({ depth: "less", depthWrite: true });
      },
      blend: () => ctx?.setScene({ blend: BLEND_NEXT[ctx.scene().blend] }),
    };
    let setting: HTMLElement;
    const toggle = toggles[s.id];
    if (toggle) {
      const b = el("button", "shd-set is-toggle");
      b.type = "button";
      b.addEventListener("click", () => {
        toggle();
        paintSettings();
        ctx?.announce(`${s.name}: ${b.textContent}`);
      });
      setting = b;
    } else setting = el("span", "shd-set");
    const frame = el("span", "shd-num");
    const picked = el("span", "shd-num shd-picked");
    r.append(name, setting, frame, picked);
    list.append(r);
    rows.set(s.id, { root: r, name, setting, frame, picked });
  }

  function paintSettings(): void {
    if (!ctx) return;
    const s = ctx.scene();
    const entries = last?.probe.program.entries;
    const set = (id: StageId, text: string): void => {
      rows.get(id)!.setting.textContent = text;
    };
    set("input", "triangle list");
    set("vertex", entries?.vertex ?? "-");
    set("primitive", `cull ${s.cull}`);
    set("raster", "1 sample");
    set("fragment", entries?.fragment ?? "-");
    set("depth", depthLabel(s));
    set("blend", blendLabel(s.blend));
    set("target", last?.probe.program.format ?? "-");
    set("compute", s.compute && entries?.compute ? entries.compute : "none");
  }

  function line(...cells: (string | Node)[]): HTMLElement {
    const p = el("p", "shd-dl");
    for (const c of cells) p.append(typeof c === "string" ? el("span", "", c) : c);
    return p;
  }

  function attrs(probe: Probe, v: number): string {
    const d = probe.vertexData;
    const base = v * FLOATS_PER_VERTEX;
    return ATTRIBUTES.map((a) => `${a.name} ${vec(d.subarray(base + a.offset, base + a.offset + a.size), a.size)}`).join("  ");
  }

  function size(type: string): number {
    const m = /vec([234])/.exec(type);
    return m ? Number(m[1]) : 1;
  }

  function paintDetail(): void {
    if (!last) {
      detail.replaceChildren();
      return;
    }
    const { probe, capture, raster, visible, trail, shaded, vertices } = last;
    const s = probe.program.scene;
    const [px, py] = probe.pick ?? [-1, -1];
    const lines: HTMLElement[] = [];
    const tri = trail ? trail.triangle : -1;
    const stencilAt = px >= 0 ? (capture.stencil[py * capture.width + px] ?? 0) : 0;
    const totals = frameTotals(last);
    switch (selected) {
      case "input":
        if (tri < 0) lines.push(line("No triangle covers the picked pixel."));
        else {
          lines.push(line(`Triangle ${tri} reads vertices ${tri * 3} to ${tri * 3 + 2} from the vertex buffer.`));
          for (let k = 0; k < 3; k++) lines.push(line(`${tri * 3 + k}`, attrs(probe, tri * 3 + k)));
        }
        break;
      case "vertex":
        if (tri < 0) lines.push(line("No triangle covers the picked pixel."));
        else if (!vertices) lines.push(line("This vertex shader can't be run on its own for inspection."));
        else {
          for (let k = 0; k < 3; k++) {
            const v = tri * 3 + k;
            const parts = vertices.outputs.map((o, i) => `${o.name} ${vec(vertices.value(v, i), size(o.type))}`);
            lines.push(line(`${v}`, parts.join("  ")));
          }
        }
        break;
      case "primitive":
        if (trail) lines.push(line(`Triangle ${tri} is ${trail.front ? "front-facing" : "back-facing"} at this pixel.`));
        else lines.push(line("No triangle covers the picked pixel."));
        lines.push(line(s.cull === "none" ? "Cull mode none keeps triangles of both facings." : `Cull mode ${s.cull} drops triangles that are ${s.cull}-facing.`));
        lines.push(line(`This frame: ${plural(totals.triangles, "triangle", "triangles")}, ${count(totals.kept)} kept, ${count(totals.culled)} culled, ${count(totals.empty)} covering no pixel centre.`));
        break;
      case "raster":
        if (!raster) lines.push(line("Fragments can't be read back with this shader."));
        else if (!visible.length) lines.push(line("No fragment at the picked pixel."));
        else
          for (const h of visible.slice(0, 4)) {
            const parts = raster.varyings.map((v, i) => `${v.name} ${vec(h.values[i] ?? [], size(v.type))}`);
            lines.push(line(`triangle ${h.triangle}`, `depth ${num(h.depth, 4)}`, h.front ? "front" : "back", parts.join("  ")));
          }
        break;
      case "fragment":
        if (!visible.length) lines.push(line("No fragment at the picked pixel."));
        else if (!shaded) lines.push(line("This fragment shader can't be run on its own for inspection."));
        else
          visible.slice(0, 4).forEach((h, i) => {
            const c = shaded[i];
            if (c) lines.push(line(`triangle ${h.triangle}`, `output ${vec(c, 4, 3)}`, swatch(c)));
          });
        break;
      case "depth":
        lines.push(line(s.depth === "always" ? "Compare always: every fragment passes." : `Compare less: a fragment passes when it is nearer than the stored depth${s.depthWrite ? ", and its depth is then stored" : "; nothing is stored"}.`));
        lines.push(line(`At this pixel: ${plural(visible.length, "fragment", "fragments")}, ${count(stencilAt)} passed.`));
        lines.push(line(`This frame: ${plural(totals.fragments, "fragment", "fragments")}, ${count(totals.passed)} passed, ${count(Math.max(0, totals.fragments - totals.passed))} failed.`));
        break;
      case "blend":
        lines.push(line(s.blend === "off" ? "Off: a fragment that passes replaces the stored colour." : s.blend === "alpha" ? "Alpha: src x src alpha + dst x (1 - src alpha)." : "Add: src + dst."));
        lines.push(line(`This frame: ${plural(totals.passed, "fragment", "fragments")} reached blending.`));
        break;
      case "target": {
        lines.push(line(`${probe.program.format}, ${capture.width} x ${capture.height} pixels.`));
        if (px >= 0) {
          const i = (py * capture.width + px) * 4;
          const c = capture.color.subarray(i, i + 4);
          const f = [...c].map((x) => x / 255);
          lines.push(line(`Stored at ${px}, ${py}: ${[...c].join(" ")}`, `as fractions ${vec(f, 4, 3)}`, swatch(f)));
        }
        lines.push(line(`This frame: ${plural(totals.written, "pixel", "pixels")} written.`));
        break;
      }
      case "compute": {
        const c = s.compute;
        const wg = probe.program.entries.workgroupSize;
        if (!c || !probe.program.compute) lines.push(line("No compute pass runs in this frame."));
        else {
          lines.push(line(`Dispatch of ${c.dispatch.join(" x ")} workgroups${wg ? `, each ${wg.join(" x ")} invocations` : ""}.`));
          lines.push(line(`Writes a ${c.texture.join(" x ")} storage texture that the render pass binds as a sampled texture.`));
        }
        break;
      }
    }
    detail.replaceChildren(...lines);
  }

  function frameTotals(r: Result): { triangles: number; kept: number; culled: number; empty: number; fragments: number; passed: number; written: number } {
    const s = r.probe.program.scene;
    let kept = 0;
    let culled = 0;
    let empty = 0;
    let fragments = 0;
    const n = r.raster?.triangles ?? 0;
    for (let i = 0; i < n; i++) {
      const f = r.raster!.front[i]!;
      const b = r.raster!.back[i]!;
      const shown = (visibleSide(s.cull, true) ? f : 0) + (visibleSide(s.cull, false) ? b : 0);
      fragments += shown;
      if (shown > 0) kept++;
      else if (f + b > 0) culled++;
      else empty++;
    }
    let passed = 0;
    let written = 0;
    for (const v of r.capture.stencil) {
      passed += v;
      if (v > 0) written++;
    }
    return { triangles: n * s.instances, kept, culled, empty, fragments, passed, written };
  }

  function paint(): void {
    for (const [id, r] of rows) {
      const on = id === selected;
      r.name.setAttribute("aria-pressed", String(on));
      r.root.classList.toggle("is-selected", on);
      r.root.classList.toggle("is-hinted", hinted.has(id));
    }
    paintSettings();
    if (!last) {
      for (const r of rows.values()) {
        r.frame.textContent = "-";
        r.picked.textContent = "-";
      }
      paintDetail();
      return;
    }
    const { probe, capture, visible, trail, shaded } = last;
    const s = probe.program.scene;
    const t = frameTotals(last);
    const vertices = (probe.scene.mesh?.count ?? 0) * s.instances;
    const [px, py] = probe.pick ?? [-1, -1];
    const stencilAt = px >= 0 ? (capture.stencil[py * capture.width + px] ?? 0) : 0;
    const set = (id: StageId, frame: string, picked: string | Node): void => {
      const r = rows.get(id)!;
      r.frame.textContent = frame;
      r.picked.replaceChildren(picked);
    };
    const hasRender = Boolean(probe.program.render);
    const tri = trail?.triangle ?? -1;
    set("input", hasRender ? plural(vertices, "vertex", "vertices") : "-", tri >= 0 ? `triangle ${tri}` : px >= 0 ? "background" : "-");
    set("vertex", hasRender ? plural(vertices, "vertex", "vertices") : "-", tri >= 0 ? `${tri * 3} to ${tri * 3 + 2}` : "-");
    set("primitive", hasRender ? `${count(t.kept)} of ${count(t.triangles)} kept` : "-", trail ? (trail.front ? "front-facing" : "back-facing") : "-");
    set("raster", hasRender ? plural(t.fragments, "fragment", "fragments") : "-", px >= 0 && hasRender ? plural(visible.length, "fragment", "fragments") : "-");
    const trailIndex = trail ? visible.indexOf(trail) : -1;
    const out = trailIndex >= 0 ? shaded?.[trailIndex] : undefined;
    const outCell = out ? colorCell(out, 2) : "-";
    set("fragment", hasRender ? plural(t.fragments, "fragment", "fragments") : "-", outCell);
    set("depth", hasRender ? `${count(t.passed)} passed` : "-", px >= 0 && hasRender ? `${count(stencilAt)} of ${count(visible.length)} passed` : "-");
    set("blend", s.blend === "off" ? "off" : plural(t.passed, "fragment", "fragments"), s.blend === "off" ? (stencilAt ? "replaced" : "-") : stencilAt ? "blended" : "-");
    let targetCell: string | Node = "-";
    if (px >= 0) {
      const i = (py * capture.width + px) * 4;
      targetCell = colorCell([...capture.color.subarray(i, i + 4)].map((x) => x / 255), 2);
    }
    set("target", plural(t.written, "pixel", "pixels"), targetCell);
    const c = s.compute;
    const wg = probe.program.entries.workgroupSize;
    const inv = c && wg ? c.dispatch[0] * c.dispatch[1] * c.dispatch[2] * wg[0] * wg[1] * wg[2] : 0;
    set("compute", c && probe.program.compute ? (inv ? plural(inv, "invocation", "invocations") : plural(c.dispatch[0] * c.dispatch[1] * c.dispatch[2], "workgroup", "workgroups")) : "-", "-");
    const g = capture.gpuMs;
    gpuTime.textContent = g ? `render pass ${g.render === null ? "-" : `${num(g.render, 3)} ms`}${probe.program.compute ? `, compute pass ${g.compute === null ? "-" : `${num(g.compute, 3)} ms`}` : ""}` : "not measured on this GPU";
    buildTime.textContent = `${num(probe.program.buildMs, 1)} ms`;
    paintDetail();
  }

  function reveal(): void {
    const box = root.closest<HTMLElement>(".shd-inspect");
    const row = rows.get(selected)?.root;
    if (!box || !row || box.scrollHeight <= box.clientHeight + 1) return;
    const r = row.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += r.top - b.top - (b.height - r.height) / 2;
  }

  function colorCell(rgba: ArrayLike<number>, digits: number): Node {
    const wrap = el("span", "shd-color");
    wrap.append(swatch(rgba), el("span", "", vec(rgba, 4, digits)));
    return wrap;
  }

  return {
    id: "pipeline",
    label: "Pipeline",
    mount(box, c) {
      ctx = c;
      box.append(root);
      paint();
    },
    apply(preset: ShaderPreset) {
      selected = (preset.stage as StageId | undefined) ?? "raster";
      paint();
      requestAnimationFrame(reveal);
    },
    async inspect(probe) {
      const [capture, raster] = await Promise.all([probe.capture(), probe.rasterize()]);
      const cull = probe.program.scene.cull;
      const visible = (raster?.hits ?? []).filter((h) => visibleSide(cull, h.front));
      let trail: Fragment | null = null;
      if (visible.length) {
        trail = probe.program.scene.depth === "less" ? visible.reduce((a, b) => (b.depth < a.depth ? b : a)) : visible[visible.length - 1]!;
      }
      const tri = trail?.triangle ?? -1;
      const [shaded, vertices] = await Promise.all([
        probe.shade(visible.slice(0, 4).map((h) => h.triangle)),
        tri >= 0 ? probe.vertices([tri * 3, tri * 3 + 1, tri * 3 + 2]) : Promise.resolve(null),
      ]);
      last = { probe, capture, raster, visible, trail, shaded, vertices };
      paint();
    },
    clear() {
      last = null;
      for (const r of rows.values()) if (r.setting instanceof HTMLButtonElement) r.setting.disabled = true;
      paint();
    },
    focus(ids, on) {
      for (const id of ids) {
        if (!id.startsWith("stage:")) continue;
        const s = id.slice(6) as StageId;
        if (on) hinted.add(s);
        else hinted.delete(s);
      }
      paint();
    },
  };
}
