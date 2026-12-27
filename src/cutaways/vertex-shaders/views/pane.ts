import "./pane.css";
import { button, el } from "../../shaders/text.ts";
import { ink } from "../../shaders/palette.ts";
import type { Pictures, Space } from "../../shaders/pictures.ts";
import type { CullSetting } from "../../shaders/preset.ts";
import { Readout, type Row } from "../../shaders/readout.ts";
import type { FrameValues } from "../../shaders/scene.ts";
import { Surface } from "../../shaders/surface.ts";
import type { Box } from "../../shaders/sheet.ts";
import type { V4 } from "../../shaders/matrix.ts";
import { SPACES, placeIn, spaceIn, type SpaceId } from "../spaces.ts";
import { BACK, BACKING, FACE } from "./kit.ts";
import { coordText, spotIn, volumeLines } from "./marks.ts";
import { clipOf, collapsed, output, stored, type VertexRead } from "./read.ts";
import { readRecord } from "./records.ts";
import type { Records } from "./kit.ts";

const THREAD = 0.4;

export interface PaneState {
  readonly values: FrameValues;
  readonly bounds: readonly V4[];
  readonly cull: CullSetting;
  readonly read: VertexRead | null;
  readonly live: boolean;
  readonly vertex: number;
  readonly shown: SpaceId | null;
  readonly entry: string;
}

function digits(values: readonly number[]): string {
  return values.map((v) => (Math.abs(v) < 0.0005 ? 0 : v).toFixed(3).padStart(7)).join("");
}

const WIDTHS: Record<string, number> = { f32: 1, u32: 1, i32: 1, vec2f: 2, vec3f: 3, vec4f: 4 };

export class VertexPane {
  readonly root = el("div", "vx-pane");
  readonly surface: Surface;
  private readonly cells = new Map<SpaceId, { button: HTMLButtonElement; at: HTMLElement }>();
  private readonly line = el("p", "vx-line");
  private readonly sides: readonly { readonly tab: HTMLButtonElement; readonly out: Readout }[];
  private readonly io = el("div", "vx-io");

  constructor(onSpace: (id: SpaceId) => void) {
    const strip = el("div", "vx-strip");
    for (const s of SPACES) {
      const b = button("vx-cell", "");
      const thumb = el("span", "vx-thumb");
      const at = el("span", "vx-at");
      b.setAttribute("aria-pressed", "false");
      b.setAttribute("aria-label", `${s.name}, ${s.by}`);
      b.append(thumb, el("span", "vx-name", s.name), el("span", "vx-by", s.by), at);
      b.addEventListener("click", () => onSpace(s.id));
      strip.append(b);
      this.cells.set(s.id, { button: b, at });
    }
    this.sides = (["Inputs", "Outputs"] as const).map((name, i) => {
      const tab = button("cw-tab vx-side", name);
      const out = new Readout(6);
      tab.addEventListener("click", () => this.side(i));
      return { tab, out };
    });
    const tabs = el("div", "vx-sides");
    tabs.append(...this.sides.map((s) => s.tab));
    this.io.append(tabs, ...this.sides.map((s) => s.out.root));
    this.root.append(strip, this.line, this.io);
    this.surface = new Surface(this.root);
    this.surface.backing = BACKING;
    for (const [i, s] of SPACES.entries()) this.surface.slots.set(s.id, strip.children[i]!.querySelector<HTMLElement>(".vx-thumb")!);
    this.side(1);
  }

  private side(k: number): void {
    this.sides.forEach((s, i) => {
      s.tab.setAttribute("aria-pressed", String(i === k));
      s.out.root.classList.toggle("is-shown", i === k);
    });
  }

  private space(id: SpaceId, s: PaneState): Space {
    const b = this.surface.box(id);
    const pad = id === "screen" ? 0 : 5;
    const box: Box = { x: b.x + pad, y: b.y + pad, w: b.w - pad * 2, h: b.h - pad * 2 };
    return spaceIn(id, s.values, box, { w: this.surface.width, h: this.surface.height }, s.bounds);
  }

  frame(encoder: GPUCommandEncoder, pictures: Pictures, s: PaneState, image: (pass: GPURenderPassEncoder, box: Box) => void): void {
    if (!this.surface.ready) return;
    const sf = this.surface;
    const pass = sf.pass(encoder);
    const all = sf.pixels({ x: 0, y: 0, w: sf.width, h: sf.height });
    for (const { id } of SPACES) {
      const b = sf.pixels(sf.box(id));
      if (b.w < 1) continue;
      pass.setScissorRect(b.x, b.y, b.w, b.h);
      if (id === "screen") image(pass, b);
      const from = this.space(id, s);
      if (id !== "screen") {
        pictures.draw(pass, "fill", all, { from, color: FACE, back: BACK, width: 1 }, true);
        pictures.draw(pass, "edges", all, { from, color: ink("text", 0.3), back: ink("text", 0.16), width: 0.6 * sf.dpr, nudge: 0.004 }, true);
        if (id === "object" && s.read && collapsed(s.read.mesh)) pictures.draw(pass, "points", all, { from, color: ink("text", 0.7), width: 1.2 * sf.dpr });
      }
      if (s.vertex < 0) continue;
      const range = [s.vertex, s.vertex + 1] as const;
      pictures.draw(pass, "points", all, { from, color: ink("bg"), width: 3.6 * sf.dpr, range });
      pictures.draw(pass, "points", all, { from, color: ink("cyan"), width: 2.4 * sf.dpr, range });
    }
    pass.end();
  }

  paint(s: PaneState): void {
    const sf = this.surface;
    if (!sf.width) return;
    sf.sheet.clear();
    const canvas = { w: sf.width, h: sf.height };
    const thread: [number, number][] = [];
    for (const { id } of SPACES) {
      const b = sf.box(id);
      if (!b.w) continue;
      const space = this.space(id, s);
      if (id !== "object" && id !== "screen") sf.sheet.clip(b, () => volumeLines(sf.sheet, s.values, spotIn(space, canvas), 0.75, id === "ndc" ? 0 : 1));
      const on = id === s.shown;
      sf.sheet.frame(b, { tone: on ? "cyan" : "line-strong", alpha: on ? 1 : 0.8 });
      if (s.live && s.vertex >= 0) {
        const p = placeIn(space, canvas, stored(s.read!, s.vertex, 0, 3), clipOf(s.read!, s.vertex));
        thread.push([p[0], p[1]]);
      }
    }
    if (thread.length) sf.sheet.line(thread, { tone: "cyan", alpha: THREAD });
  }

  text(s: PaneState, records: Records | null, focus: ReadonlySet<string>): void {
    for (const [id, c] of this.cells) {
      c.button.setAttribute("aria-pressed", String(id === s.shown));
      c.at.textContent = s.read && s.vertex >= 0 ? coordText(id, s.read, s.vertex).replaceAll(",", "") : "";
    }
    const main = s.shown ?? "clip";
    const info = SPACES.find((x) => x.id === main)!;
    this.line.textContent = s.read && s.vertex >= 0 ? `${info.name}  ${coordText(main, s.read, s.vertex)}` : "";
    const [ins, outs] = this.sides;
    if (!s.read || s.vertex < 0) {
      ins!.out.show("Inputs", "", "", []);
      outs!.out.show("Outputs", "", "", []);
      return;
    }
    const r = s.read;
    const copy = Math.floor(s.vertex / r.vertices);
    const index = s.vertex % r.vertices;
    const lit = (id: string): Partial<Row> => (focus.has(id) || (id.startsWith("vx:in") && focus.has("vx:inputs")) || (id.startsWith("vx:out") && focus.has("vx:outputs")) ? { tone: "pick" } : {});
    const rows: Row[] = [
      { label: "position", text: digits(stored(r, s.vertex, 0, 3)), ...lit("vx:in:position") },
      { label: "normal", text: digits(stored(r, s.vertex, 3, 3)), ...lit("vx:in:normal") },
      { label: "uv", text: digits(stored(r, s.vertex, 6, 2)), ...lit("vx:in:uv") },
      { label: r.instances > 1 ? "instance" : "index", text: (r.instances > 1 ? `${copy}`.padStart(7) : `${index}`.padStart(7)), ...lit("vx:in:instance") },
    ];
    if (records) {
      const row = readRecord(records.spec, records.data, records.spec.by === "instance" ? copy : index);
      if (records.spec.by === "instance") {
        rows[3] = { label: "index", text: `${index}`.padStart(7) + `   instance ${copy}`, ...lit("vx:in:instance") };
        rows.push({ label: "offset", text: digits(row.offset ?? []), ...(focus.has("vx:records") ? { tone: "pick" as const } : {}) });
        rows.push({ label: "scale", text: digits(row.scale ?? []), color: row.tint ?? null, ...(focus.has("vx:records") ? { tone: "pick" as const } : {}) });
      } else {
        const used = (row.weights ?? []).map((w, k) => ({ w, j: row.joints?.[k] ?? 0 })).filter((x) => x.w > 0);
        const cell = (v: string): string => v.padStart(7);
        rows.push({ label: "joints", text: used.map((x) => cell(String(x.j))).join(""), ...(focus.has("vx:records") ? { tone: "pick" as const } : {}) });
        rows.push({ label: "weights", text: used.map((x) => cell(x.w.toFixed(3))).join(""), ...(focus.has("vx:records") ? { tone: "pick" as const } : {}) });
      }
    }
    ins!.out.show("Inputs", `one of ${(r.vertices * r.instances).toLocaleString("en-US")}`, "", rows);
    outs!.out.show(
      "Outputs",
      s.live ? s.entry : `at ${r.values.time.toFixed(2)} s`,
      "",
      r.outputs.slice(0, 6).map((o, slot) => ({ label: o.name, text: digits(output(r, s.vertex, slot).slice(0, WIDTHS[o.type] ?? 4)), ...lit(`vx:out:${o.name}`) })),
    );
  }

  clear(): void {
    for (const c of this.cells.values()) c.button.disabled = true;
  }
}
