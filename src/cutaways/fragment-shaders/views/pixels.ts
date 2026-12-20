import "./pixels.css";
import { el, num, swatch, vec, type InspectorContext, type InspectorView } from "../../shaders/inspector";
import type { ShaderPreset } from "../../shaders/preset";
import type { Capture, Probe } from "../../shaders/probe";
import { fragmentOutputs, readRegion, readSamples, shadeAt, type Cell, type RegionRead, type Samples, type Slot } from "./readback";

type Mode = "colour" | "coverage" | "fragments" | "samples";

const MODES: readonly { id: Mode; label: string }[] = [
  { id: "colour", label: "Colour" },
  { id: "coverage", label: "Coverage" },
  { id: "fragments", label: "Fragments" },
  { id: "samples", label: "Samples" },
];

const SIZE = 10;
const SAMPLE_AT: readonly [number, number][] = [
  [0.375, 0.125],
  [0.875, 0.375],
  [0.125, 0.625],
  [0.625, 0.875],
];

type RowId = "fragments" | "triangle" | "position" | "in0" | "in1" | "in2" | "dpdx" | "xdiff" | "dpdy" | "ydiff" | "mip" | "out0" | "out1" | "out2" | "stored" | "time";

const ROWS: readonly RowId[] = ["fragments", "triangle", "position", "in0", "in1", "in2", "dpdx", "xdiff", "dpdy", "ydiff", "mip", "out0", "out1", "out2", "stored", "time"];

const ALIASES: Readonly<Record<string, readonly RowId[]>> = { "px:samples": ["stored"], "px:quad": ["xdiff", "ydiff"], "px:outputs": ["out0", "out1", "out2"] };

interface Result {
  readonly probe: Probe;
  readonly capture: Capture;
  readonly region: RegionRead | null;
  readonly samples: Samples | null;
  readonly shown: Slot | null;
  readonly visible: readonly Slot[];
  readonly shaded: (Float32Array | null)[][] | null;
  readonly locations: readonly number[];
  readonly offset: readonly [number, number];
}

function visibleSide(cull: string, front: boolean): boolean {
  return cull === "none" || (cull === "back" ? front : !front);
}

function components(type: string): number {
  const m = /vec([234])/.exec(type);
  return m ? Number(m[1]) : 1;
}

function format(v: ArrayLike<number>, type: string, digits: number): string {
  const n = components(type);
  if (/^(u32|i32|vec[234][ui]|vec[234]<[ui]32>)$/.test(type.replace(/\s+/g, ""))) {
    const out: string[] = [];
    for (let i = 0; i < n; i++) out.push(String(Math.round(v[i] ?? 0)));
    return out.join(" ");
  }
  return vec(v, n, digits);
}

export function pixelsView(): InspectorView {
  let ctx: InspectorContext | null = null;
  let mode: Mode = "colour";
  let focusInput = "";
  let last: Result | null = null;
  const hinted = new Set<string>();

  const root = el("div", "frg");
  const left = el("div", "frg-left");
  const modes = el("div", "frg-modes");
  modes.setAttribute("role", "group");
  modes.setAttribute("aria-label", "Grid");
  const modeButtons = new Map<Mode, HTMLButtonElement>();
  for (const m of MODES) {
    const b = el("button", "cw-tab", m.label);
    b.type = "button";
    b.addEventListener("click", () => {
      mode = m.id;
      paint();
    });
    modes.append(b);
    modeButtons.set(m.id, b);
  }
  const canvas = el("canvas", "frg-grid");
  canvas.setAttribute("role", "img");
  const key = el("p", "frg-key");
  left.append(modes, canvas, key);

  const list = el("dl", "frg-rows");
  const rows = new Map<RowId, { root: HTMLElement; label: HTMLElement; value: HTMLElement }>();
  for (const id of ROWS) {
    const r = el("div", "frg-row");
    r.dataset.row = id;
    const dt = el("dt");
    const dd = el("dd");
    r.append(dt, dd);
    list.append(r);
    rows.set(id, { root: r, label: dt, value: dd });
  }
  root.append(left, list);

  function set(id: RowId, label: string, value: string | Node | (string | Node)[]): void {
    const r = rows.get(id)!;
    r.label.textContent = label;
    const parts = Array.isArray(value) ? value : [value];
    r.value.replaceChildren(...parts.map((p) => (typeof p === "string" ? el("span", "", p) : p)));
  }

  function colorParts(rgba: ArrayLike<number>, digits = 3): (string | Node)[] {
    return [swatch(rgba), vec(rgba, 4, digits)];
  }

  function cellAt(r: RegionRead, x: number, y: number): Cell | null {
    const cx = x - r.region.x;
    const cy = y - r.region.y;
    if (cx < 0 || cy < 0 || cx >= r.region.w || cy >= r.region.h) return null;
    return r.cells[cy * r.region.w + cx] ?? null;
  }

  function visibleCount(cell: Cell, cull: string): number {
    if (cull === "none") return cell.total;
    return cull === "back" ? cell.front : cell.total - cell.front;
  }

  function quadOf(x: number, y: number, offset: readonly [number, number]): [number, number] {
    return [Math.floor((x - offset[0]) / 2) * 2 + offset[0], Math.floor((y - offset[1]) / 2) * 2 + offset[1]];
  }

  function coverage(r: RegionRead, triangle: number, cull: string, offset: readonly [number, number]): { covered: Set<number>; helpers: Set<number> } {
    const covered = new Set<number>();
    const { x: rx, y: ry, w, h } = r.region;
    r.cells.forEach((c, i) => {
      if (c.slots.some((s) => s.triangle === triangle && visibleSide(cull, s.front))) covered.add(i);
    });
    const helpers = new Set<number>();
    for (const i of covered) {
      const [qx, qy] = quadOf(rx + (i % w), ry + Math.floor(i / w), offset);
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        const cx = qx + dx - rx;
        const cy = qy + dy - ry;
        if (cx < 0 || cy < 0 || cx >= w || cy >= h) continue;
        const j = cy * w + cx;
        if (!covered.has(j)) helpers.add(j);
      }
    }
    return { covered, helpers };
  }

  function helperCounts(r: RegionRead, cull: string, offset: readonly [number, number]): number[] {
    const out = new Array<number>(r.cells.length).fill(0);
    const triangles = new Set<number>();
    for (const c of r.cells) for (const s of c.slots) if (visibleSide(cull, s.front)) triangles.add(s.triangle);
    for (const t of triangles) for (const i of coverage(r, t, cull, offset).helpers) out[i]!++;
    return out;
  }

  function paintGrid(): void {
    const g = canvas.getContext("2d");
    if (!g) return;
    const cssW = canvas.clientWidth || 240;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(cssW * dpr);
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }
    const cell = px / SIZE;
    const style = getComputedStyle(root);
    const line = style.getPropertyValue("--frg-line").trim() || "rgba(255,255,255,0.08)";
    const strong = style.getPropertyValue("--frg-strong").trim() || "rgba(255,255,255,0.3)";
    const accent = style.getPropertyValue("--cw").trim() || "#67d4e8";
    const accentRgb = style.getPropertyValue("--cw-rgb").trim() || "103 212 232";
    const text = style.getPropertyValue("--text").trim() || "#e6e6e6";
    g.clearRect(0, 0, px, px);
    g.fillStyle = "rgb(14 15 17)";
    g.fillRect(0, 0, px, px);
    for (const b of modeButtons) b[1].setAttribute("aria-pressed", String(b[0] === mode));
    if (!last || !last.region) {
      key.textContent = "";
      drawLines(g, cell, px, line, strong, [0, 0]);
      return;
    }
    const { capture, region: r, samples, shown, offset, probe } = last;
    const cull = probe.program.scene.cull;
    const rgb = (c: ArrayLike<number>, a = 1): string => `rgb(${Math.round(c[0]!)} ${Math.round(c[1]!)} ${Math.round(c[2]!)} / ${a})`;
    const { x: rx, y: ry, w } = r.region;
    if (mode === "colour" || mode === "samples") {
      for (let i = 0; i < r.cells.length; i++) {
        const cx = i % w;
        const cy = Math.floor(i / w);
        let c: ArrayLike<number>;
        if (mode === "samples" && samples) c = samples.resolved.subarray(i * 4, i * 4 + 4);
        else {
          const at = ((ry + cy) * capture.width + rx + cx) * 4;
          c = capture.color.subarray(at, at + 4);
        }
        g.fillStyle = rgb(c);
        g.fillRect(cx * cell, cy * cell, cell, cell);
        if (mode === "samples" && samples) {
          const s = cell * 0.24;
          for (let k = 0; k < samples.count; k++) {
            const v = samples.samples.subarray((i * samples.count + k) * 4, (i * samples.count + k) * 4 + 4);
            const [sx, sy] = SAMPLE_AT[k]!;
            g.fillStyle = "rgb(255 255 255 / 0.3)";
            g.fillRect((cx + sx) * cell - s / 2 - dpr, (cy + sy) * cell - s / 2 - dpr, s + 2 * dpr, s + 2 * dpr);
            g.fillStyle = rgb([v[0]! * 255, v[1]! * 255, v[2]! * 255]);
            g.fillRect((cx + sx) * cell - s / 2, (cy + sy) * cell - s / 2, s, s);
          }
        }
      }
      key.textContent = mode === "samples" ? (samples ? "Four samples on the resolved colour" : "Samples can't be read for this shader") : `Pixels ${rx}, ${ry} to ${rx + w - 1}, ${ry + r.region.h - 1}`;
    } else if (mode === "coverage") {
      if (shown) {
        const { covered, helpers } = coverage(r, shown.triangle, cull, offset);
        r.cells.forEach((c, i) => {
          const cx = i % w;
          const cy = Math.floor(i / w);
          if (covered.has(i)) {
            g.fillStyle = `rgb(${accentRgb} / 0.42)`;
            g.fillRect(cx * cell, cy * cell, cell, cell);
          } else if (c.slots.some((s) => visibleSide(cull, s.front))) {
            g.fillStyle = "rgb(255 255 255 / 0.14)";
            g.fillRect(cx * cell, cy * cell, cell, cell);
          }
          if (helpers.has(i)) {
            g.save();
            g.beginPath();
            g.rect(cx * cell, cy * cell, cell, cell);
            g.clip();
            g.strokeStyle = hinted.has("px:helpers") ? accent : `rgb(${accentRgb} / 0.7)`;
            g.lineWidth = Math.max(1, dpr) * (hinted.has("px:helpers") ? 2 : 1);
            for (let d = -cell; d < cell * 2; d += cell / 4) {
              g.beginPath();
              g.moveTo(cx * cell + d, cy * cell);
              g.lineTo(cx * cell + d + cell, cy * cell + cell);
              g.stroke();
            }
            g.restore();
          }
        });
        key.replaceChildren(keySwatch("fill"), el("span", "", `triangle ${shown.triangle}`), keySwatch("hatch"), el("span", "", "helper"));
      } else key.textContent = "No triangle covers the picked pixel";
    } else {
      const helpers = helperCounts(r, cull, offset);
      g.font = `${Math.round(cell * 0.4)}px ${style.getPropertyValue("--mono").trim() || "monospace"}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      r.cells.forEach((c, i) => {
        const cx = i % w;
        const cy = Math.floor(i / w);
        const f = visibleCount(c, cull);
        const h = helpers[i]!;
        if (f + h > 0) {
          g.fillStyle = `rgb(${accentRgb} / ${Math.min(0.7, 0.08 + 0.09 * (f + h))})`;
          g.fillRect(cx * cell, cy * cell, cell, cell);
          g.fillStyle = text;
          g.fillText(h ? `${f}+${h}` : `${f}`, (cx + 0.5) * cell, (cy + 0.54) * cell);
        }
      });
      key.textContent = "Fragments per pixel, plus helpers";
    }
    drawLines(g, cell, px, line, strong, [((offset[0] - rx) % 2 + 2) % 2, ((offset[1] - ry) % 2 + 2) % 2]);
    const pick = probe.pick;
    if (pick) {
      const cx = pick[0] - rx;
      const cy = pick[1] - ry;
      if (mode === "coverage" || hinted.has("px:quad")) {
        const [qx, qy] = quadOf(pick[0], pick[1], offset);
        g.strokeStyle = text;
        g.lineWidth = Math.max(2, 2 * dpr);
        g.strokeRect((qx - rx) * cell + 1, (qy - ry) * cell + 1, cell * 2 - 2, cell * 2 - 2);
      }
      g.strokeStyle = accent;
      g.lineWidth = Math.max(2, 2 * dpr);
      g.strokeRect(cx * cell + 2, cy * cell + 2, cell - 4, cell - 4);
    }
  }

  function keySwatch(kind: "fill" | "hatch"): HTMLElement {
    return el("span", `frg-swatch is-${kind}`);
  }

  function drawLines(g: CanvasRenderingContext2D, cell: number, px: number, line: string, strong: string, phase: readonly [number, number]): void {
    for (let i = 0; i <= SIZE; i++) {
      const quadX = (i - phase[0]) % 2 === 0;
      const quadY = (i - phase[1]) % 2 === 0;
      g.fillStyle = quadX ? strong : line;
      g.fillRect(Math.min(px - 1, Math.round(i * cell)) - (quadX ? 0.5 : 0), 0, quadX ? 2 : 1, px);
      g.fillStyle = quadY ? strong : line;
      g.fillRect(0, Math.min(px - 1, Math.round(i * cell)) - (quadY ? 0.5 : 0), px, quadY ? 2 : 1);
    }
  }

  function paintRows(): void {
    for (const [id, r] of rows) r.root.classList.toggle("is-hinted", hinted.has(`px:${id}`) || [...hinted].some((h) => ALIASES[h]?.includes(id)));
    if (!last) {
      for (const id of ROWS) set(id, rowLabel(id), "-");
      return;
    }
    const { probe, capture, region: r, shown, visible, shaded, locations, offset, samples } = last;
    const s = probe.program.scene;
    const pick = probe.pick;
    const cell = r && pick ? cellAt(r, pick[0], pick[1]) : null;
    const passed = pick ? (capture.stencil[pick[1] * capture.width + pick[0]] ?? 0) : 0;
    set("fragments", "Fragments", cell ? `${visibleCount(cell, s.cull)} rasterized, ${passed} passed` : "-");
    set("triangle", "Triangle", shown ? `${shown.triangle}, ${shown.front ? "front-facing" : "back-facing"}` : r ? "none, background" : "-");
    set("position", "position", shown ? vec(shown.position, 4, 3) : "-");
    const varyings = r?.varyings ?? [];
    (["in0", "in1", "in2"] as const).forEach((id, i) => {
      const v = varyings[i];
      set(id, v ? v.name : "", v && shown ? format(shown.values[i] ?? [], v.type, 3) : v ? "-" : "");
    });
    const fi = Math.max(0, varyings.findIndex((v) => v.name === focusInput) >= 0 ? varyings.findIndex((v) => v.name === focusInput) : varyings.findIndex((v) => v.name === "uv"));
    const fv = varyings[fi];
    const n = fv ? components(fv.type) : 0;
    set("dpdx", fv ? `dpdxFine ${fv.name}` : "dpdxFine", fv && shown ? vec(shown.dx[fi] ?? [], n, 4) : "-");
    set("dpdy", fv ? `dpdyFine ${fv.name}` : "dpdyFine", fv && shown ? vec(shown.dy[fi] ?? [], n, 4) : "-");
    if (fv && shown && r && pick) {
      const [qx, qy] = quadOf(pick[0], pick[1], offset);
      const valueAt = (x: number, y: number): Float32Array | null => {
        const c = cellAt(r, x, y);
        const slot = c?.slots.find((t) => t.triangle === shown.triangle);
        return slot ? (slot.values[fi] ?? null) : null;
      };
      const diff = (a: Float32Array | null, b: Float32Array | null, first: string, second: string): string => (a && b ? vec(Array.from(a, (x, k) => x - b[k]!), n, 4) : `the ${a ? second : first} pixel is a helper`);
      set("xdiff", "Right minus left", diff(valueAt(qx + 1, pick[1]), valueAt(qx, pick[1]), "right", "left"));
      set("ydiff", "Lower minus upper", diff(valueAt(pick[0], qy + 1), valueAt(pick[0], qy), "lower", "upper"));
    } else {
      set("xdiff", "Right minus left", "-");
      set("ydiff", "Lower minus upper", "-");
    }
    const lod = shown?.lod;
    set("mip", "Mip level for uv", lod && r ? `${r.levels > 1 ? `${num(lod[0], 2)} sampled` : "1 level"}, ${num(lod[1], 2)} from dpdx and dpdy` : "-");
    const outRows = ["out0", "out1", "out2"] as const;
    if (s.blend !== "off") {
      outRows.forEach((id, i) => {
        const f = visible[i];
        const o = shaded?.[i]?.[0];
        set(id, f ? "Output" : "", f ? (o ? [`triangle ${f.triangle}`, ...colorParts(o)] : [`triangle ${f.triangle}`, "discarded"]) : "");
      });
    } else {
      outRows.forEach((id, i) => {
        const loc = locations[i];
        const o = shaded?.[0]?.[i];
        const label = loc === undefined ? "" : `Output ${loc}`;
        set(id, label, loc === undefined ? "" : !shown ? "-" : o ? colorParts(o) : o === null ? "discarded" : "-");
      });
    }
    if (pick) {
      const at = (pick[1] * capture.width + pick[0]) * 4;
      const stored = [...capture.color.subarray(at, at + 4)].map((x) => x / 255);
      if (mode === "samples" && samples && r) {
        const i = (pick[1] - r.region.y) * r.region.w + (pick[0] - r.region.x);
        const parts: (string | Node)[] = [];
        for (let k = 0; k < samples.count; k++) {
          const v = samples.samples.subarray((i * samples.count + k) * 4, (i * samples.count + k) * 4 + 4);
          parts.push(swatch(v));
        }
        const res = [...samples.resolved.subarray(i * 4, i * 4 + 4)].map((x) => x / 255);
        set("stored", "Resolved", [...parts, ...colorParts(res)]);
      } else set("stored", "Stored", colorParts(stored));
    } else set("stored", "Stored", "-");
    const g = capture.gpuMs;
    set("time", "GPU time", g ? `render pass ${g.render === null ? "-" : `${num(g.render, 3)} ms`}` : "not measured on this GPU");
  }

  function rowLabel(id: RowId): string {
    const labels: Partial<Record<RowId, string>> = { fragments: "Fragments", triangle: "Triangle", position: "position", dpdx: "dpdxFine", xdiff: "Right minus left", dpdy: "dpdyFine", ydiff: "Lower minus upper", mip: "Mip level for uv", out0: "Output 0", stored: "Stored", time: "GPU time" };
    return labels[id] ?? "";
  }

  function paint(): void {
    paintGrid();
    paintRows();
  }

  return {
    id: "pixels",
    label: "Pixels",
    mount(box, c) {
      ctx = c;
      box.append(root);
      new ResizeObserver(() => paintGrid()).observe(canvas);
      paint();
    },
    apply(preset: ShaderPreset) {
      const inspect = preset.inspect ?? {};
      const m = inspect.grid as Mode | undefined;
      mode = MODES.some((x) => x.id === m) ? m! : "colour";
      focusInput = typeof inspect.input === "string" ? inspect.input : "";
      paint();
    },
    async inspect(probe) {
      const pick = probe.pick;
      if (!pick) {
        last = null;
        paint();
        return;
      }
      const w = Math.min(SIZE, probe.width - (probe.width % 2));
      const h = Math.min(SIZE, probe.height - (probe.height % 2));
      const qx = Math.floor(pick[0] / 2) * 2;
      const qy = Math.floor(pick[1] / 2) * 2;
      const region = {
        x: Math.max(0, Math.min(qx - 4, probe.width - w - (probe.width % 2))),
        y: Math.max(0, Math.min(qy - 4, probe.height - h - (probe.height % 2))),
        w,
        h,
      };
      const [capture, regionRead, samples] = await Promise.all([probe.capture(), readRegion(probe, region), readSamples(probe, region)]);
      const s = probe.program.scene;
      const cell = regionRead ? cellAt(regionRead, pick[0], pick[1]) : null;
      const visible = (cell?.slots ?? []).filter((x) => visibleSide(s.cull, x.front));
      let shown: Slot | null = null;
      if (visible.length) shown = s.depth === "less" ? visible.reduce((a, b) => (b.position[2]! < a.position[2]! ? b : a)) : visible[visible.length - 1]!;
      const outputs = fragmentOutputs(probe.program.source.code);
      const triangles = s.blend !== "off" ? visible.slice(0, 3).map((x) => x.triangle) : shown ? [shown.triangle] : [];
      const shaded = await shadeAt(probe, triangles, outputs);
      const offset: [number, number] = [shown && Math.abs(shown.quad[0]) > 0.5 ? 1 : 0, shown && Math.abs(shown.quad[1]) > 0.5 ? 1 : 0];
      last = { probe, capture, region: regionRead, samples, shown, visible, shaded, locations: outputs.locations, offset };
      paint();
      ctx?.announce("");
    },
    clear() {
      last = null;
      paint();
    },
    focus(ids, on) {
      for (const id of ids) {
        if (!id.startsWith("px:")) continue;
        if (on) hinted.add(id);
        else hinted.delete(id);
      }
      paint();
    },
  };
}
