import "./vertices.css";
import { count, el, num, vec, type InspectorView } from "../../shaders/inspector";
import type { ShaderPreset } from "../../shaders/preset";
import type { Probe } from "../../shaders/probe";
import { ATTRIBUTES, FLOATS_PER_VERTEX } from "../../shaders/scene";
import { examine, readWords, type Examined } from "./run";

export interface RecordField {
  readonly name: string;
  readonly offset: number;
  readonly size: number;
  readonly kind: "f32" | "u32";
}

export interface RecordSpec {
  readonly title: string;
  readonly binding: number;
  readonly by: "vertex" | "instance";
  readonly stride: number;
  readonly fields: readonly RecordField[];
}

interface Row {
  readonly key: string;
  readonly group: string;
  readonly groupKey: string;
  readonly name: string;
  readonly values: readonly string[];
}

const NO_TRIANGLE = "No triangle covers the picked pixel.";
const NO_MIRROR = "This vertex shader can't be run on its own for inspection.";

function records(preset: ShaderPreset): RecordSpec | null {
  const r = preset.inspect?.records as RecordSpec | undefined;
  return r && typeof r.binding === "number" ? r : null;
}

async function readRecords(probe: Probe, spec: RecordSpec, indices: readonly number[]): Promise<string[][] | null> {
  const per = spec.stride / 4;
  const words: number[] = [];
  for (const index of indices) for (let k = 0; k < per; k++) words.push(index * per + k);
  const data = await readWords(probe, spec.binding, words);
  if (!data) return null;
  const f = new Float32Array(data.buffer);
  return indices.map((_, i) =>
    spec.fields.map((field) => {
      const at = i * per + field.offset / 4;
      if (field.kind === "u32") return Array.from(data.subarray(at, at + field.size)).join(" ");
      return vec(f.subarray(at, at + field.size), field.size);
    }),
  );
}

export function verticesView(): InspectorView {
  let spec: RecordSpec | null = null;
  const hinted = new Set<string>();
  let rows: Row[] = [];
  let note = "";

  const root = el("div", "vx");
  const table = el("div", "vx-table");
  const noteEl = el("p", "vx-note");
  const foot = el("dl", "vx-foot");
  const footValue = (label: string): HTMLElement => {
    const wrap = el("div");
    const dd = el("dd");
    wrap.append(el("dt", "", label), dd);
    foot.append(wrap);
    return dd;
  };
  const runsOut = footValue("Vertex shader invocations");
  const distinctOut = footValue("Distinct vertices");
  const fragmentsOut = footValue("Fragments");
  root.append(table, noteEl, foot);

  function paint(): void {
    const names = el("div", "vx-names");
    const cols = [0, 1, 2].map(() => el("div", "vx-col"));
    let group = "";
    for (const r of rows) {
      const first = r.group !== group && r.group !== "";
      group = r.group;
      if (first) for (const c of cols) c.append(el("p", "vx-group", group));
      const cls = `vx-row${r.key === "vertex" ? " vx-head" : ""}${first ? " is-first" : ""}${hinted.has(r.key) || hinted.has(r.groupKey) ? " is-hinted" : ""}`;
      const nameCls = r.groupKey && r.groupKey !== "fixed" ? "vx-name is-code" : "vx-name";
      const name = el("p", cls);
      if (r.group) name.append(el("span", "vx-grp", first ? group : ""), el("span", nameCls, r.name));
      else name.append(el("span", "vx-name vx-wide", r.name));
      names.append(name);
      cols.forEach((c, i) => {
        const p = el("p", cls);
        p.append(el("span", nameCls, r.name), el("span", "vx-val", r.values[i] ?? "-"));
        c.append(p);
      });
    }
    table.replaceChildren(names, ...cols);
    noteEl.textContent = note;
  }

  function skeleton(inputs: readonly string[], outputs: readonly string[]): Row[] {
    const dash = ["-", "-", "-"];
    const out: Row[] = [
      { key: "vertex", group: "", groupKey: "", name: "Vertex", values: dash },
      { key: "copies", group: "", groupKey: "", name: "In the buffer", values: dash },
    ];
    for (const n of inputs) out.push({ key: `in:${n}`, group: "Inputs", groupKey: "inputs", name: n, values: dash });
    if (spec) for (const f of spec.fields) out.push({ key: `rec:${f.name}`, group: spec.title, groupKey: "records", name: f.name, values: dash });
    for (const n of outputs) out.push({ key: `out:${n}`, group: "Outputs", groupKey: "outputs", name: n, values: dash });
    out.push(
      { key: "ndc", group: "Fixed stages", groupKey: "fixed", name: "NDC", values: dash },
      { key: "framebuffer", group: "Fixed stages", groupKey: "fixed", name: "Framebuffer", values: dash },
    );
    return out;
  }

  function attributeValue(data: Float32Array, vertex: number, location: number, size: number): string {
    const a = ATTRIBUTES.find((x) => x.location === location);
    if (!a) return "-";
    const base = vertex * FLOATS_PER_VERTEX + a.offset;
    const parts: number[] = [];
    for (let k = 0; k < size; k++) parts.push(k < a.size ? data[base + k]! : k === 3 ? 1 : 0);
    return vec(parts, size);
  }

  function fill(probe: Probe, x: Examined, recs: string[][] | null): void {
    const plan = x.plan;
    const instances = probe.program.scene.instances;
    const inputs = plan?.inputs.map((i) => i.name) ?? ATTRIBUTES.map((a) => a.name);
    const outputs = plan?.outputs.map((o) => o.name) ?? ["position"];
    rows = skeleton(inputs, outputs);
    const s = probe.program.scene;
    const fragments = !x.picked ? null : s.cull === "back" ? x.picked.front : s.cull === "front" ? x.picked.back : x.picked.front + x.picked.back;
    runsOut.textContent = count((probe.mesh?.count ?? 0) * instances);
    distinctOut.textContent = count(x.distinct);
    fragmentsOut.textContent = fragments === null ? "-" : count(fragments);
    if (!x.hit) {
      note = probe.program.render ? NO_TRIANGLE : "";
      return;
    }
    note = plan && x.detail ? "" : NO_MIRROR;
    const set = (key: string, values: string[]): void => {
      const i = rows.findIndex((r) => r.key === key);
      if (i >= 0) rows[i] = { ...rows[i]!, values };
    };
    set(
      "vertex",
      x.corners.map((p) => (instances > 1 ? `${p.vertex}, instance ${p.instance}` : `${p.vertex}`)),
    );
    set(
      "copies",
      x.copies.map((g, i) => (g.length < 2 ? "once" : `${g.length} times${x.detail ? (x.same[i] ? ", same outputs" : ", outputs differ") : ""}`)),
    );
    const data = probe.vertexData;
    if (plan) {
      for (const input of plan.inputs) {
        set(
          `in:${input.name}`,
          x.corners.map((p) => {
            if (input.location !== null) return attributeValue(data, p.vertex, input.location, input.size);
            if (input.builtin === "vertex_index") return `${p.vertex}`;
            if (input.builtin === "instance_index") return `${p.instance}`;
            return "-";
          }),
        );
      }
    } else {
      for (const a of ATTRIBUTES) set(`in:${a.name}`, x.corners.map((p) => attributeValue(data, p.vertex, a.location, a.size)));
    }
    if (spec && recs) spec.fields.forEach((f, k) => set(`rec:${f.name}`, recs.map((r) => r[k] ?? "-")));
    if (plan && x.detail) {
      const detail = x.detail;
      plan.outputs.forEach((o, k) => set(`out:${o.name}`, x.corners.map((_, i) => vec(detail.value(i, k), o.size))));
      set(
        "ndc",
        x.corners.map((_, i) => {
          const c = detail.value(i, plan.position);
          const w = c[3]!;
          return w === 0 ? "-" : vec([c[0]! / w, c[1]! / w, c[2]! / w], 3, 3);
        }),
      );
    }
    if (x.points) {
      set(
        "framebuffer",
        x.points.map((p) => (p[3]! > 0 ? `${num(p[0]!, 1)} ${num(p[1]!, 1)}  depth ${num(p[2]!, 4)}` : "clipped")),
      );
    }
  }

  return {
    id: "vertices",
    label: "Vertices",
    mount(box) {
      box.append(root);
      rows = skeleton(
        ATTRIBUTES.map((a) => a.name),
        ["position"],
      );
      paint();
    },
    apply(preset) {
      spec = records(preset);
    },
    async inspect(probe) {
      const x = await examine(probe, { all: false, detail: true });
      let recs: string[][] | null = null;
      if (spec && x.hit) recs = await readRecords(probe, spec, x.corners.map((p) => (spec!.by === "vertex" ? p.vertex : p.instance)));
      fill(probe, x, recs);
      paint();
    },
    clear() {
      rows = skeleton(
        ATTRIBUTES.map((a) => a.name),
        ["position"],
      );
      note = "";
      runsOut.textContent = "-";
      distinctOut.textContent = "-";
      fragmentsOut.textContent = "-";
      paint();
    },
    focus(ids, on) {
      for (const id of ids) {
        if (!id.startsWith("vx:")) continue;
        const key = id.slice(3);
        if (on) hinted.add(key);
        else hinted.delete(key);
      }
      paint();
    },
  };
}
