import { NAMES, evenShare, flows, type View } from "./cluster.ts";
import { rgba } from "./palette.ts";
import type { Term } from "./preset.ts";
import type { Surface } from "./surface.ts";

export interface ColumnsPaint {
  readonly view: View;
  readonly amounts: readonly number[] | undefined;
  readonly total: number;
  readonly key: number;
  readonly picked: string | null;
  readonly t: number;
  has(term: Term): boolean;
  lit(terms: readonly Term[]): number;
}

export interface Scale {
  readonly unit: number;
  readonly pitch: number;
  readonly across: number;
  readonly column: number;
}

const DOTS = 1200;

export function scale(width: number, height: number, p: ColumnsPaint): Scale {
  const column = width / NAMES.length;
  const pitch = column < 70 ? 2.8 : 3.6;
  const across = Math.max(1, Math.floor((column - (column < 70 ? 6 : 16)) / pitch));
  const room = across * Math.max(1, Math.floor((height - 4) / pitch));
  const tallest = Math.max(
    ...[...flows(p.view, p.amounts).values()].map((f) => f.kept + f.arrived + f.left),
    ...(p.view.after.capacity.size ? p.view.after.capacity.values() : [0]),
  );
  let unit = Math.max(1, Math.round(p.total / DOTS)) * (column < 70 ? 2 : 1);
  while (tallest / unit > room) unit *= 2;
  return { unit, pitch, across, column };
}

export function drawColumns(s: Surface, p: ColumnsPaint): Scale | null {
  if (!s.ready) return null;
  const { ctx, colors, width, height } = s;
  s.clear();
  const k = scale(width, height, p);
  const base = height - 2;
  const { after } = p.view;
  const all = flows(p.view, p.amounts);
  const r = k.pitch * 0.31;
  const load = p.lit(["load"]);
  const own = p.amounts && after.holders[p.key] ? Math.round(p.amounts[p.key]! / k.unit) : 0;

  NAMES.forEach((node, i) => {
    const x0 = i * k.column + (k.column - k.across * k.pitch) / 2;
    const f = all.get(node)!;
    const here = after.nodes.includes(node);
    const quiet = p.picked && p.picked !== node ? 0.35 : 1;
    ctx.globalAlpha = 1;
    ctx.strokeStyle = here ? colors.lineStrong : colors.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0 - 2, height - 0.5);
    ctx.lineTo(x0 + k.across * k.pitch + 2, height - 0.5);
    ctx.stroke();

    const kept = Math.round(f.kept / k.unit);
    const arrived = Math.round((f.kept + f.arrived) / k.unit) - kept;
    const left = Math.round(f.left / k.unit);
    const mine = after.holders[p.key]![0] === node ? own : 0;
    const row = (from: number, to: number, paint: (x: number, y: number) => void): void => {
      for (let n = from; n < to; n++) paint(x0 + (n % k.across) * k.pitch + k.pitch / 2, base - Math.floor(n / k.across) * k.pitch - k.pitch / 2);
    };
    const fill = (from: number, to: number, color: string, alpha: number, size = r): void => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      row(from, to, (x, y) => {
        ctx.moveTo(x + size, y);
        ctx.arc(x, y, size, 0, Math.PI * 2);
      });
      ctx.fill();
    };
    fill(0, kept, colors.nodes[node]!, load * quiet);
    fill(kept, kept + arrived, colors.moved, p.lit(["load", "moved"]) * quiet * p.t, r * 1.18);
    if (mine) fill(0, mine, colors.cyan, p.lit(["load", "hot"]), r * 1.18);
    ctx.globalAlpha = p.lit(["moved"]) * quiet * 0.75 * p.t;
    ctx.strokeStyle = colors.moved;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    row(kept + arrived, kept + arrived + left, (x, y) => {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    });
    ctx.stroke();

    if (!here) return;
    const level = (n: number): number => Math.round(base - (n / k.unit / k.across) * k.pitch) + 0.5;
    const line = (n: number, color: string, dash: number[], w: number, alpha: number): void => {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = w + 3;
      ctx.strokeStyle = rgba(colors.bg, 0.75);
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(i * k.column + 3, level(n));
      ctx.lineTo((i + 1) * k.column - 3, level(n));
      ctx.stroke();
      ctx.lineWidth = w;
      ctx.strokeStyle = color;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(i * k.column + 3, level(n));
      ctx.lineTo((i + 1) * k.column - 3, level(n));
      ctx.stroke();
      ctx.setLineDash([]);
    };
    line(evenShare(after, node, p.total), p.has("even") ? colors.cyan : colors.text, [3, 3], p.has("even") ? 2 : 1, p.lit(["even", "load"]));
    const cap = after.capacity.get(node);
    if (cap && !p.amounts) line(cap, p.has("limit") ? colors.cyan : colors.text, [], p.has("limit") ? 2.5 : 1.5, p.lit(["limit", "load"]));
  });
  ctx.globalAlpha = 1;
  return k;
}
