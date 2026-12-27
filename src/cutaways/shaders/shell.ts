import { CodePanel } from "./editor.ts";
import type { PaneInfo } from "./page.ts";
import { Surface } from "./surface.ts";
import { button, el } from "./text.ts";

export class Shell {
  readonly root = el("div", "shd");
  readonly play = button("cw-btn shd-play", "Play");
  readonly tools = el("div", "shd-tools");
  readonly pickOut = el("span", "shd-readout shd-pickout", "");
  readonly timeOut = el("span", "shd-readout shd-time", "0.00 s");
  readonly main: Surface;
  readonly note = el("p", "shd-note");
  readonly code = new CodePanel();
  readonly panes = new Map<string, HTMLElement>();
  readonly first: string;
  open: string;
  onOpen: (id: string) => void = () => {};
  private readonly lower = el("div", "shd-lower");
  private readonly tabs = new Map<string, HTMLButtonElement>();

  constructor(panes: readonly PaneInfo[]) {
    const bar = el("div", "shd-bar");
    bar.append(this.play, this.tools, this.pickOut, this.timeOut);
    const box = el("div", "shd-main");
    this.main = new Surface(box);
    this.main.canvas.tabIndex = 0;
    this.main.canvas.setAttribute("role", "img");
    box.append(this.note);
    const list = el("div", "shd-tablist");
    list.setAttribute("role", "tablist");
    list.setAttribute("aria-label", "Panels");
    const row = el("div", "shd-tabs");
    row.append(list, this.code.reset);
    for (const p of [...panes, { id: "code", label: "Code" }]) this.add(p, list);
    this.root.append(bar, box, row, this.lower);
    this.first = panes[0]?.id ?? "code";
    this.open = this.first;
  }

  show(id: string): void {
    this.open = id;
    this.code.setLive(id === "code");
    for (const box of this.lower.children) {
      const on = box.id === `shd-pane-${id}`;
      box.classList.toggle("is-shown", on);
      (box as HTMLElement).inert = !on;
    }
    for (const [k, tab] of this.tabs) tab.setAttribute("aria-selected", String(k === id));
    this.onOpen(id);
  }

  private add(p: PaneInfo, list: HTMLElement): void {
    const box = el("div", "shd-pane");
    box.id = `shd-pane-${p.id}`;
    box.setAttribute("role", "tabpanel");
    box.setAttribute("aria-label", p.label);
    if (p.id === "code") box.append(this.code.root);
    else this.panes.set(p.id, box);
    const tab = button("cw-tab", p.label);
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", box.id);
    tab.addEventListener("click", () => this.show(p.id));
    this.tabs.set(p.id, tab);
    list.append(tab);
    this.lower.append(box);
  }
}
