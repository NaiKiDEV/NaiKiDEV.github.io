import "./pane.css";
import { button, el, num } from "../../shaders/text.ts";
import { drawCore } from "../../shaders/pipeline/core.ts";
import { Readout, type Row } from "../../shaders/readout.ts";
import { Surface } from "../../shaders/surface.ts";
import { components, type Field } from "../../shaders/wgsl-shape.ts";
import { cellAt, fragmentsAt } from "../patch.ts";
import type { Draw, Scene } from "./kit.ts";
import { paintLoupe, type Mode } from "./loupe.ts";

const MODES: readonly { readonly id: Mode; readonly label: string }[] = [
  { id: "colour", label: "Colour" },
  { id: "coverage", label: "Coverage" },
  { id: "fragments", label: "Fragments" },
  { id: "samples", label: "Samples" },
];

const PARTS = ["detail", "pixels", "layers", "values"] as const;
type Part = (typeof PARTS)[number];

const ROWS = 12;

function digits(values: ArrayLike<number>, n: number, places = 3): string {
  return Array.from({ length: n }, (_, i) => {
    const v = values[i] ?? 0;
    return (Math.abs(v) < 0.5 * 10 ** -places ? 0 : v).toFixed(places).padStart(places + 4);
  }).join("");
}

function typed(v: ArrayLike<number>, field: Field): string {
  const shape = components(field.type);
  const n = shape?.count ?? 1;
  if (shape && shape.scalar !== "f32") return Array.from({ length: n }, (_, i) => String(Math.round(v[i] ?? 0)).padStart(7)).join("");
  return digits(v, n);
}

export class FragmentPane {
  readonly root = el("div", "fr-pane");
  readonly surface: Surface;
  mode: Mode = "colour";
  input = "";
  private readonly modes = new Map<Mode, HTMLButtonElement>();
  private readonly tabs = new Map<Part, HTMLButtonElement>();
  private readonly parts = new Map<Part, HTMLElement>();
  private readonly layers = el("span", "", "");
  private readonly out = new Readout(ROWS);

  constructor(onMode: () => void) {
    const list = el("div", "fr-parts");
    const modes = el("div", "fr-modes");
    modes.setAttribute("role", "group");
    modes.setAttribute("aria-label", "Pixels");
    for (const m of MODES) {
      const b = button("cw-tab", m.label);
      b.addEventListener("click", () => {
        this.mode = m.id;
        this.press();
        onMode();
      });
      modes.append(b);
      this.modes.set(m.id, b);
    }
    this.root.append(list);
    const slots = new Map<Part, HTMLElement>();
    for (const id of PARTS) {
      const part = el("div", `fr-part is-${id}`);
      const tab = button("cw-tab", id[0]!.toUpperCase() + id.slice(1));
      tab.addEventListener("click", () => {
        this.show(id);
        onMode();
      });
      list.append(tab);
      if (id === "pixels") part.append(modes);
      if (id === "layers") {
        const name = el("p", "fr-name");
        name.append(el("strong", "", "Layers"), this.layers);
        part.append(name);
      }
      if (id === "values") part.append(this.out.root);
      else {
        const slot = el("div", "fr-slot");
        part.append(slot);
        slots.set(id, slot);
      }
      this.root.append(part);
      this.tabs.set(id, tab);
      this.parts.set(id, part);
    }
    this.surface = new Surface(this.root);
    for (const [id, slot] of slots) this.surface.slots.set(id, slot);
    this.press();
    this.show("detail");
  }

  private press(): void {
    for (const [id, b] of this.modes) b.setAttribute("aria-pressed", String(id === this.mode));
  }

  show(id: Part): void {
    for (const [k, part] of this.parts) {
      part.classList.toggle("is-shown", k === id);
      this.tabs.get(k)!.setAttribute("aria-pressed", String(k === id));
    }
  }

  apply(mode: unknown, input: unknown, detail: string | null): void {
    this.mode = MODES.find((m) => m.id === mode)?.id ?? "colour";
    this.input = typeof input === "string" ? input : "";
    const tab = this.tabs.get("detail")!;
    tab.textContent = detail ?? "";
    tab.hidden = detail === null;
    this.press();
    this.show(detail === null ? "pixels" : "detail");
  }

  private on(id: Part, d: Draw): boolean {
    return !d.phone || this.parts.get(id)!.classList.contains("is-shown");
  }

  paint(d: Draw, scene: Scene): void {
    const { sheet } = this.surface;
    if (!this.surface.width) return;
    sheet.clear();
    if (this.on("pixels", d)) paintLoupe(sheet, this.surface.box("pixels"), d, this.mode);
    if (this.on("layers", d) && d.read) drawCore(sheet, this.surface.box("layers"), d.read.pipeline.steps, d.scene, { colors: true });
    if (d.phone && this.on("detail", d)) scene.aside?.(sheet, this.surface.box("detail"), d);
  }

  text(d: Draw): void {
    const r = d.read;
    if (!r) {
      this.layers.textContent = "";
      this.out.show("Values", "", "", []);
      return;
    }
    const lit = (id: string, ...more: string[]): Partial<Row> => ([`px:${id}`, ...more].some((k) => d.focus.has(k)) ? { tone: "pick" } : {});
    const { shown, loupe, pipeline } = r;
    const n = pipeline.steps.length;
    const passed = pipeline.steps.filter((s) => s.passed).length;
    this.layers.textContent = n ? `${passed} of ${n} written` : "";
    const cell = loupe && d.pick ? cellAt(loupe, d.pick[0], d.pick[1]) : null;
    const rows: Row[] = [
      { label: "fragments", text: `${cell ? fragmentsAt(cell, d.scene.cull) : 0}`.padStart(7), ...lit("fragments") },
      { label: "triangle", text: shown ? `${shown.triangle}`.padStart(7) + (shown.front ? "  front-facing" : "  back-facing") : "   none", ...lit("triangle") },
    ];
    if (shown && loupe) {
      const p = shown.position;
      rows.push({ label: "position", text: [p[0]!.toFixed(1), p[1]!.toFixed(1), p[2]!.toFixed(3), p[3]!.toFixed(3)].map((v) => v.padStart(7)).join(""), ...lit("position") });
      loupe.varyings.slice(0, 3).forEach((v, i) => rows.push({ label: v.name, text: typed(shown.values[i] ?? [], v), ...lit(`in${i}`) }));
      const at = Math.max(0, loupe.varyings.findIndex((v) => v.name === (this.input || "uv")));
      const field = loupe.varyings[at];
      if (field) {
        const size = components(field.type)?.count ?? 1;
        const named = (fn: string): string => (field.name.length > 5 ? fn : `${fn} ${field.name}`);
        const smooth = components(field.type)?.scalar === "f32";
        if (smooth) {
          rows.push({ label: named("dpdx"), text: digits(shown.dx[at] ?? [], size, 4), ...lit("dpdx", "px:quad") });
          rows.push({ label: named("dpdy"), text: digits(shown.dy[at] ?? [], size, 4), ...lit("dpdy", "px:quad") });
        }
      }
      if (shown.lod) rows.push({ label: "mip level", text: loupe.levels > 1 ? num(Math.max(0, shown.lod[1]), 2).padStart(7) : "", ...lit("mip") });
      const colors = r.shaded?.[d.scene.blend === "off" ? 0 : r.shaded.length - 1] ?? [];
      r.outputs.locations.slice(0, 2).forEach((loc, i) => {
        const v = colors[i];
        rows.push({ label: `output ${loc}`, text: v ? digits(v, 4, 2) : "discarded", color: v ?? null, ...lit(`out${i}`, "px:outputs") });
      });
    }
    const last = pipeline.steps[n - 1]?.after ?? [...d.scene.clear, 1];
    const c = pipeline.capture;
    const i = d.pick ? (d.pick[1] * c.width + d.pick[0]) * 4 : -1;
    const stored = i >= 0 ? [0, 1, 2, 3].map((k) => c.color[i + k]! / 255) : last;
    const kept = d.scene.blend === "off" && r.shaded?.[0]?.[0] === null ? last : stored;
    rows.splice(ROWS - 1);
    rows.push({ label: "stored", text: digits(kept, 4, 2), color: kept, ...lit("stored", "px:samples") });
    this.out.show("Values", shown ? "of the picked fragment" : "no fragment", "", rows);
  }

  clear(): void {
    for (const b of [...this.modes.values(), ...this.tabs.values()]) b.disabled = true;
  }
}
