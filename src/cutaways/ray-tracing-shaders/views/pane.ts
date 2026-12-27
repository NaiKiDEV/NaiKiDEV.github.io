import "./pane.css";
import { button, el } from "../../shaders/text.ts";
import { Readout } from "../../shaders/readout.ts";
import { Surface } from "../../shaders/surface.ts";
import type { Draw, Places, Scene } from "./kit.ts";
import type { DrawnPicture } from "./picture.ts";

const ROWS = 11;
const RAYS = 6;
const NAMED = 4;

type Part = "detail" | "values";

export interface PaneEvents {
  show(): void;
  ray(index: number): void;
  step(by: number): void;
}

export class RayPane {
  readonly root = el("div", "rt-pane");
  readonly surface: Surface;
  private readonly tabs = new Map<Part, HTMLButtonElement>();
  private readonly parts = new Map<Part, HTMLElement>();
  private readonly rays: HTMLButtonElement[] = [];
  private readonly back = button("cw-btn", "Back");
  private readonly next = button("cw-btn", "Step");
  private readonly count = el("span", "rt-count");
  private readonly out = new Readout(ROWS);

  constructor(events: PaneEvents) {
    const rays = el("div", "rt-rays");
    rays.setAttribute("role", "group");
    rays.setAttribute("aria-label", "Rays of the picked pixel");
    for (let i = 0; i < RAYS; i++) {
      const b = button("cw-tab", "");
      b.addEventListener("click", () => events.ray(i));
      rays.append(b);
      this.rays.push(b);
    }
    const steps = el("div", "rt-steps");
    this.back.setAttribute("aria-label", "Previous step of the trace");
    this.next.setAttribute("aria-label", "Next step of the trace");
    this.back.addEventListener("click", () => events.step(-1));
    this.next.addEventListener("click", () => events.step(1));
    steps.append(this.count, this.back, this.next);
    const list = el("div", "rt-parts");
    this.root.append(rays, steps, list);
    const slot = el("div", "rt-slot");
    for (const id of ["detail", "values"] as const) {
      const box = el("div", `rt-part is-${id}`);
      box.append(id === "detail" ? slot : this.out.root);
      const tab = button("cw-tab", id === "detail" ? "Detail" : "Values");
      tab.addEventListener("click", () => {
        this.show(id);
        events.show();
      });
      list.append(tab);
      this.root.append(box);
      this.tabs.set(id, tab);
      this.parts.set(id, box);
    }
    this.surface = new Surface(this.root);
    this.surface.canvas.setAttribute("role", "img");
    this.surface.slots.set("detail", slot);
    this.show("detail");
  }

  show(id: Part): void {
    for (const [k, box] of this.parts) {
      box.classList.toggle("is-shown", k === id);
      this.tabs.get(k)!.setAttribute("aria-pressed", String(k === id));
    }
    this.root.classList.toggle("is-reading", id === "values");
  }

  apply(scene: Scene): void {
    this.tabs.get("detail")!.textContent = scene.detail;
    this.show("detail");
  }

  open(phone: boolean): boolean {
    return !phone || this.parts.get("detail")!.classList.contains("is-shown");
  }

  paint(d: Draw, scene: Scene, at: Places, drawn: DrawnPicture | null): void {
    const { sheet } = this.surface;
    sheet.clear();
    if (!this.open(d.phone)) return;
    if (drawn && at.image) drawn.draw(sheet, at.image.box, at.image.crop);
    scene.aside(sheet, d, at);
  }

  text(d: Draw, scene: Scene): void {
    const rays = d.log?.rays ?? [];
    this.rays.forEach((b, i) => {
      const r = rays[i];
      b.textContent = r ? (i < NAMED ? `${i + 1} ${r.role}` : String(i + 1)) : "";
      if (r && i >= NAMED) b.setAttribute("aria-label", `${i + 1} ${r.role}`);
      b.disabled = !r;
      b.setAttribute("aria-pressed", String(Boolean(r) && r === d.ray));
      b.classList.toggle("is-lit", Boolean(r && d.focus.has(`ray:${r.role}`)));
    });
    this.back.disabled = this.next.disabled = !d.log?.steps.length;
    this.place(d);
    this.out.show("Values", d.ray ? `of ray ${d.ray.index + 1}` : "", "", scene.rows(d).slice(0, ROWS));
    this.surface.canvas.setAttribute("aria-label", `${scene.detail}. ${scene.label(d)}`);
  }

  place(d: Draw): void {
    this.count.textContent = d.log?.steps.length ? `${Math.min(d.log.steps.length, d.step)} of ${d.log.steps.length}` : "";
  }
}
