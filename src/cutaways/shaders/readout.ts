import { el } from "./text.ts";
import { css } from "./palette.ts";

export interface Row {
  readonly label?: string;
  readonly text: string;
  readonly quiet?: boolean;
  readonly color?: ArrayLike<number> | null;
  readonly tone?: "pick" | "bad";
}

export class Readout {
  readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly side: HTMLElement;
  private readonly lead: HTMLElement;
  private readonly rows: { root: HTMLElement; label: HTMLElement; text: HTMLElement; color: HTMLElement }[] = [];

  constructor(count: number) {
    this.root = el("div", "shd-read");
    const head = el("div", "shd-read-head");
    this.title = el("span", "shd-read-title");
    this.side = el("span", "shd-read-side");
    head.append(this.title, this.side);
    this.lead = el("p", "shd-read-lead");
    const body = el("div", "shd-read-rows");
    for (let i = 0; i < count; i++) {
      const root = el("div", "shd-read-row");
      const label = el("span", "shd-read-label");
      const text = el("span", "shd-read-text");
      const color = el("span", "shd-read-color");
      root.append(label, text, color);
      body.append(root);
      this.rows.push({ root, label, text, color });
    }
    this.root.append(head, this.lead, body);
  }

  show(title: string, side: string, lead: string, rows: readonly Row[]): void {
    this.title.textContent = title;
    this.side.textContent = side;
    this.lead.textContent = lead;
    this.rows.forEach((r, i) => {
      const row = rows[i];
      r.label.textContent = row?.label ?? "";
      r.text.textContent = row?.text ?? "";
      r.root.dataset.tone = row ? (row.quiet ? "quiet" : (row.tone ?? "")) : "none";
      r.color.style.background = row?.color ? css(row.color) : "";
      r.color.classList.toggle("is-on", Boolean(row?.color));
    });
  }
}

export function columns(cells: readonly string[], widths: readonly number[]): string {
  return cells.map((c, i) => (i < cells.length - 1 ? c.padEnd(widths[i] ?? 0) : c)).join("");
}
