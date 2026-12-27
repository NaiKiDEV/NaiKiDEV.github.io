import { el } from "./elements.ts";
import type { Plan } from "./model.ts";

export class Targets {
  readonly root = el("div", "dk-targets");
  private readonly pick: (name: string) => void;
  private names = "";

  constructor(pick: (name: string) => void) {
    this.pick = pick;
    this.root.setAttribute("role", "group");
    this.root.setAttribute("aria-label", "Target stage");
  }

  render(p: Plan): void {
    const names = p.stages.map((s) => s.name).join("|");
    const fresh = names !== this.names || !this.root.childElementCount;
    if (fresh) {
      this.names = names;
      this.root.replaceChildren(el("span", "dk-label", "Target"), ...p.stages.map((s) => this.tab(s.name)));
    }
    this.root.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(i === p.target)));
    if (fresh && this.root.scrollWidth > this.root.clientWidth) this.reveal(p.target);
  }

  private reveal(at: number): void {
    const b = this.root.querySelectorAll("button")[at];
    if (b) this.root.scrollLeft += b.getBoundingClientRect().right - this.root.getBoundingClientRect().right;
  }

  private tab(name: string): HTMLButtonElement {
    const b = el("button", "tl-tab", name);
    b.type = "button";
    b.addEventListener("click", () => this.pick(name));
    return b;
  }
}
