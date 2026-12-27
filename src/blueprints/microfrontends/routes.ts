import { svg } from "../kit/sheets";
import type { DrawPart } from "../kit/types";

const ROW = 15;

interface RouteRow {
  readonly path: string;
  readonly on: boolean;
  readonly parts: readonly boolean[];
}

interface RouteTable {
  readonly rows: readonly RouteRow[];
  readonly axes: readonly number[];
}

export function routesPart(table: RouteTable): DrawPart {
  return { kind: "draw", id: "routes", h: table.rows.length * ROW, state: table, draw: (host, w, h) => draw(host, table, w, h) };
}

function draw(host: SVGGElement, table: RouteTable, w: number, h: number): void {
  host.replaceChildren();
  const matched = table.rows.findIndex((r) => r.on);
  const y = (row: number): number => row * ROW + 7.5;
  if (matched >= 0) {
    const band = svg("rect", { x: -4, y: matched * ROW, width: w + 8, height: ROW });
    band.dataset.tone = "read";
    band.style.fill = "color-mix(in srgb, var(--tone) 13%, transparent)";
    host.append(band);
  }
  table.axes.forEach((x, i) => {
    const first = table.rows.findIndex((r) => r.parts[i]);
    if (first < 0) return;
    const line = svg("path", { d: `M${x} ${y(first)}V${h + 1}` });
    line.style.stroke = "var(--line-strong)";
    host.append(line);
    if (matched < 0 || !table.rows[matched]?.parts[i]) return;
    const lit = svg("path", { d: `M${x} ${y(matched)}V${h + 1}` });
    lit.dataset.tone = "read";
    lit.style.stroke = "var(--tone)";
    lit.style.strokeWidth = "1.5";
    host.append(lit);
  });
  table.rows.forEach((row, r) => {
    const name = svg("text", { x: 0, y: r * ROW + 11 }, row.path);
    name.dataset.tone = row.on ? "strong" : "muted";
    host.append(name);
    row.parts.forEach((has, i) => {
      if (!has) return;
      const dot = svg("circle", { cx: table.axes[i] ?? 0, cy: y(r), r: row.on ? 3.6 : 2.6 });
      dot.style.stroke = row.on ? "var(--tone)" : "rgb(236 232 223 / 0.6)";
      dot.style.fill = row.on ? "var(--tone)" : "#15181a";
      if (row.on) dot.dataset.tone = "read";
      host.append(dot);
    });
  });
}
