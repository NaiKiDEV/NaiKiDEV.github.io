import "./pane.css";
import { button, el } from "../../shaders/text.ts";
import { Readout } from "../../shaders/readout.ts";
import { Surface } from "../../shaders/surface.ts";
import type { Draw, Scene } from "./kit.ts";

const ROWS = 11;

type Part = "detail" | "values";

export class ComputePane {
  readonly root = el("div", "cp-pane");
  readonly surface: Surface;
  private readonly tabs = new Map<Part, HTMLButtonElement>();
  private readonly parts = new Map<Part, HTMLElement>();
  private readonly out = new Readout(ROWS);

  constructor(onShow: () => void) {
    const list = el("div", "cp-parts");
    this.root.append(list);
    const slot = el("div", "cp-slot");
    for (const id of ["detail", "values"] as const) {
      const box = el("div", `cp-part is-${id}`);
      box.append(id === "detail" ? slot : this.out.root);
      const tab = button("cw-tab", id === "detail" ? "Detail" : "Values");
      tab.addEventListener("click", () => {
        this.show(id);
        onShow();
      });
      list.append(tab);
      this.root.append(box);
      this.tabs.set(id, tab);
      this.parts.set(id, box);
    }
    this.surface = new Surface(this.root);
    this.surface.canvas.setAttribute("role", "img");
    this.surface.slots.set("detail", slot);
    this.surface.backing = { depth: true };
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

  paint(d: Draw, scene: Scene): void {
    const { sheet } = this.surface;
    sheet.clear();
    if (this.open(d.phone)) scene.aside(sheet, d.aside, d);
  }

  text(d: Draw, scene: Scene): void {
    if (!d.read) {
      this.out.show("Values", "", "", []);
      return;
    }
    this.out.show("Values", d.live ? "of the picked invocation" : "", "", scene.rows(d).slice(0, ROWS));
    this.surface.canvas.setAttribute("aria-label", `${scene.detail}. ${scene.label(d)}`);
  }

  clear(): void {
    for (const b of this.tabs.values()) b.disabled = true;
  }
}
