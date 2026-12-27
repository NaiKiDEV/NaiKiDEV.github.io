import type { Cost } from "./ledger.ts";
import type { Paint, View } from "./paint.ts";
import type { Pen, Rect } from "./pen.ts";

export class CostView implements View {
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  cost: Cost | null = null;
  period = "";

  draw(pen: Pen, p: Paint): void {
    const { rect, cost } = this;
    if (!cost) return;
    const kind = p.runner.world.kind;
    const half = rect.h / 2;
    const rows = [
      { title: "Values written to add or remove a component", archetype: cost.written.archetype, sparse: cost.written.sparse },
      { title: "Lookups by id while iterating", archetype: cost.lookups.archetype, sparse: cost.lookups.sparse },
    ];
    pen.text(this.period, rect.x + rect.w, rect.y + 11, "muted", 1, "sans", "right");
    rows.forEach((row, i) => {
      const y = rect.y + i * half;
      const most = Math.max(row.archetype, row.sparse, 1);
      pen.text(row.title, rect.x, y + 11, "text", 1);
      this.bar(pen, "Tables", row.archetype, most, kind === "archetype", y + 17);
      this.bar(pen, "Sparse sets", row.sparse, most, kind === "sparse", y + 17 + (half - 21) / 2);
    });
  }

  private bar(pen: Pen, label: string, value: number, most: number, on: boolean, y: number): void {
    const { rect } = this;
    const x = rect.x + 74;
    const w = value === 0 ? 0 : Math.max(2, (value / most) * (rect.w - 74 - 44));
    pen.text(label, rect.x, y + 11, on ? "text" : "muted", 1, on ? "strong" : "sans");
    if (w) pen.fill(x, y + 3, w, 7, on ? "text" : "muted", on ? 0.95 : 0.7);
    else pen.line(x, y + 7, x + 6, y + 7, "muted");
    pen.text(String(value), x + w + (w ? 6 : 12), y + 11, on ? "text" : "muted", 1, "mono");
  }
}
