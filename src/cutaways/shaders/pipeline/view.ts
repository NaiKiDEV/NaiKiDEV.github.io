import "./view.css";
import { el } from "../text.ts";
import type { PageContext, PageFrame } from "../page.ts";
import type { BlendSetting, CullSetting } from "../preset.ts";
import { Readout, type Row } from "../readout.ts";
import type { Box, Sheet } from "../sheet.ts";
import { Surface } from "../surface.ts";
import { DRAW_STAGES, drawStage } from "./draw.ts";
import type { PipelineKit } from "./kit.ts";
import { drawLoupe, type LoupeView } from "./loupe.ts";
import { STAGES, depthLabel, frameLine, leadLine, pickedRows, timeLine, type PipelineRead, type StageId } from "./stages.ts";

const CULL_NEXT: Record<CullSetting, CullSetting> = { back: "front", front: "none", none: "back" };
const BLEND_NEXT: Record<BlendSetting, BlendSetting> = { off: "alpha", alpha: "add", add: "off" };

interface Cell {
  readonly root: HTMLElement;
  readonly button: HTMLButtonElement;
  readonly settings: readonly HTMLElement[];
}

export interface PipelineExtra {
  readonly title: string;
  readonly side: string;
  readonly lead: string;
  readonly rows: readonly Row[];
  draw?(pass: GPURenderPassEncoder, box: Box): void;
  paint(sheet: Sheet, box: Box): void;
}

export interface PipelineViewOptions {
  readonly onSelect: (id: StageId) => void;
}

export class PipelineView {
  readonly root: HTMLElement;
  readonly surface: Surface;
  selected: StageId = "raster";
  shown: StageId = "raster";
  read: PipelineRead | null = null;
  kit: PipelineKit | null = null;
  extra: PipelineExtra | null = null;
  private readonly ctx: PageContext;
  private readonly cells = new Map<StageId, Cell>();
  private readonly hinted = new Set<StageId>();
  private readonly readout = new Readout(6);
  private readonly foot: HTMLElement;
  private readonly phoneSet = el("div", "shd-pipe-set");

  constructor(ctx: PageContext, options: PipelineViewOptions) {
    this.ctx = ctx;
    this.root = el("div", "shd-pipe");
    const strip = el("div", "shd-strip");
    for (const s of STAGES) {
      const root = el("div", "shd-cell");
      const button = el("button", "shd-cell-pick");
      button.type = "button";
      button.setAttribute("aria-label", s.title);
      button.setAttribute("aria-pressed", "false");
      const thumb = el("span", "shd-thumb");
      button.append(thumb, el("span", "shd-cell-name", s.name));
      button.addEventListener("click", () => options.onSelect(s.id));
      const setting = this.setting(s.id);
      root.append(button, setting);
      strip.append(root);
      const phone = this.setting(s.id);
      this.phoneSet.append(phone);
      this.cells.set(s.id, { root, button, settings: [setting, phone] });
    }
    const detail = el("div", "shd-detail");
    const loupe = el("div", "shd-loupe");
    const text = el("div", "shd-detail-text");
    this.foot = el("p", "shd-foot");
    text.append(this.readout.root, this.foot);
    detail.append(loupe, text);
    this.root.append(strip, this.phoneSet, detail);
    this.surface = new Surface(this.root);
    for (const s of STAGES) this.surface.slots.set(s.id, this.cells.get(s.id)!.button.querySelector<HTMLElement>(".shd-thumb")!);
    this.surface.slots.set("loupe", loupe);
    this.paintText();
  }

  private setting(id: StageId): HTMLElement {
    const ctx = this.ctx;
    const toggles: Partial<Record<StageId, () => void>> = {
      primitive: () => ctx.setScene({ cull: CULL_NEXT[ctx.settings().cull] }),
      depth: () => {
        const s = ctx.settings();
        if (s.depth === "less" && s.depthWrite) ctx.setScene({ depth: "less", depthWrite: false });
        else if (s.depth === "less") ctx.setScene({ depth: "always", depthWrite: false });
        else ctx.setScene({ depth: "less", depthWrite: true });
      },
      blend: () => ctx.setScene({ blend: BLEND_NEXT[ctx.settings().blend] }),
    };
    const toggle = toggles[id];
    if (!toggle) return el("span", "shd-set");
    const b = el("button", "shd-set is-toggle");
    b.type = "button";
    const title = STAGES.find((s) => s.id === id)!.title;
    b.addEventListener("click", () => {
      toggle();
      this.paintText();
      ctx.announce(`${title}: ${b.textContent}`);
    });
    return b;
  }

  select(id: StageId): void {
    this.selected = id;
    this.shown = id;
    this.paintText();
  }

  show(id: StageId): void {
    if (this.shown === id) return;
    this.shown = id;
    this.paintText();
  }

  hint(ids: readonly string[], on: boolean): void {
    for (const id of ids) {
      if (!id.startsWith("stage:")) continue;
      const s = id.slice(6) as StageId;
      if (on) this.hinted.add(s);
      else this.hinted.delete(s);
    }
    this.paintText();
  }

  get hintedStage(): StageId | null {
    return [...this.hinted].pop() ?? null;
  }

  private settingText(id: StageId): string {
    const s = this.ctx.settings();
    const e = this.ctx.program?.entries;
    switch (id) {
      case "input":
        return "triangle list";
      case "vertex":
        return e?.vertex ?? "-";
      case "primitive":
        return `cull ${s.cull}`;
      case "raster":
        return "1 sample";
      case "fragment":
        return e?.fragment ?? "-";
      case "depth":
        return depthLabel(s);
      case "blend":
        return s.blend;
      case "target":
        return "stored";
      case "compute":
        return s.compute && e?.compute ? e.compute : "none";
    }
  }

  paintText(): void {
    const visible = this.hintedStage ?? this.shown;
    for (const [id, c] of this.cells) {
      c.button.setAttribute("aria-pressed", String(id === visible));
      const text = this.settingText(id);
      for (const s of c.settings) if (s.textContent !== text) s.textContent = text;
      c.settings[1]!.classList.toggle("is-shown", id === visible);
    }
    const info = STAGES.find((s) => s.id === visible)!;
    if (!this.read) {
      this.readout.show(info.title, "", "", []);
      this.foot.textContent = "";
      return;
    }
    if (this.extra) this.readout.show(this.extra.title, this.extra.side, this.extra.lead, this.extra.rows);
    else this.readout.show(info.title, frameLine(visible, this.read), leadLine(visible, this.read), pickedRows(visible, this.read, this.surface.width < 640));
    this.foot.textContent = timeLine(this.read);
  }

  frame(f: PageFrame, computed: ((pass: GPURenderPassEncoder, box: Box) => void) | null, loupe: LoupeView): void {
    const kit = this.kit;
    if (!kit?.full || !this.surface.ready) return;
    const s = this.surface;
    const pass = s.pass(f.encoder);
    const whole: Box = { x: 0, y: 0, w: f.width, h: f.height };
    const triangle = this.read?.trail?.triangle ?? -1;
    DRAW_STAGES.forEach((id, stage) => {
      drawStage(pass, kit, f, { box: s.pixels(s.box(id)), source: whole, stage, t: 1, dpr: s.dpr, mark: 0.4 * s.dpr, line: 0.45 * s.dpr, culled: 0.12, triangle: -1, edges: stage === 3 ? 0 : 1 });
    });
    computed?.(pass, s.pixels(s.box("compute")));
    if (this.extra) this.extra.draw?.(pass, s.pixels(s.box("loupe")));
    else drawLoupe(pass, kit, f, s, this.hintedStage ?? this.shown, loupe, triangle);
    pass.end();
  }

  paint(loupe: LoupeView): void {
    const s = this.surface;
    if (!s.width) return;
    const sheet = s.sheet;
    sheet.clear();
    const visible = this.hintedStage ?? this.shown;
    const p = this.ctx.pick();
    const t = this.read?.probe;
    const thread: [number, number][] = [];
    for (const { id } of STAGES) {
      const b = s.box(id);
      if (!b.w) continue;
      const on = id === visible;
      sheet.frame(b, { tone: on ? "cyan" : "line-strong", alpha: on ? 1 : 0.8 });
      if (id === "compute" && !this.ctx.program?.compute) sheet.line([[b.x, b.y + b.h], [b.x + b.w, b.y]], { tone: "line-strong" });
      if (p && t && id !== "compute") {
        thread.push([b.x + ((p[0] + 0.5) / t.width) * b.w, b.y + ((p[1] + 0.5) / t.height) * b.h]);
      }
    }
    if (this.ctx.program?.render && thread.length) {
      sheet.line(thread, { tone: "cyan", alpha: 0.35 });
      for (const [x, y] of thread) sheet.dot(x, y, 1.8, "cyan");
    }
    if (this.extra) this.extra.paint(sheet, s.box("loupe"));
    else loupe.paint(sheet, s.box("loupe"), visible, this.read);
  }

  clear(): void {
    this.read = null;
    for (const c of this.cells.values()) for (const s of c.settings) if (s instanceof HTMLButtonElement) s.disabled = true;
    this.paintText();
  }
}
