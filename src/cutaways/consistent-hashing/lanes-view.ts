import { SPACE } from "../hashing/hash.ts";
import { KEYS, NAMES } from "./cluster.ts";
import type { Paint } from "./drawing.ts";
import { rgba } from "./palette.ts";
import type { Surface } from "./surface.ts";

const TICKS = ["0", "1/4", "1/2", "3/4", "1"];

interface Geometry {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly lane: number;
}

function geometry(width: number, height: number): Geometry {
  const left = 30;
  const top = 26;
  return { left, top, width: width - left - 1, height: height - top - 8, lane: (width - left - 1) / NAMES.length };
}

function laneOf(node: string): number {
  return NAMES.indexOf(node as (typeof NAMES)[number]);
}

function spread(index: number, copy: number): number {
  return (((index * 0.61803398875 + copy * 0.37) % 1) - 0.5) * 0.74;
}

function place(g: Geometry, index: number, node: string, copy = 0): [number, number] {
  return [
    g.left + (laneOf(node) + 0.5 + spread(index, copy)) * g.lane,
    g.top + (KEYS[index]!.hash / SPACE) * g.height,
  ];
}

export function nearestInLanes(p: Paint, width: number, height: number, x: number, y: number): number {
  const g = geometry(width, height);
  let best = 0;
  let gap = Infinity;
  p.view.after.holders.forEach((holders, i) => {
    holders.forEach((node, copy) => {
      const [kx, ky] = place(g, i, node, copy);
      const d = (kx - x) ** 2 + (ky - y) ** 2;
      if (d < gap) {
        gap = d;
        best = i;
      }
    });
  });
  return best;
}

export function drawLanes(s: Surface, p: Paint): void {
  const { ctx, colors } = s;
  const g = geometry(s.width, s.height);
  const { after, before, change, moves, moved } = p.view;
  const present = new Set(after.nodes);
  const small = g.lane < 52;

  ctx.textBaseline = "middle";
  ctx.lineWidth = 1;
  TICKS.forEach((label, i) => {
    const y = Math.round(g.top + (i / 4) * g.height) + 0.5;
    ctx.strokeStyle = colors.line;
    ctx.beginPath();
    ctx.moveTo(g.left - 4, y);
    ctx.lineTo(g.left + g.width, y);
    ctx.stroke();
    ctx.font = `11px ${colors.mono}`;
    ctx.fillStyle = colors.muted;
    ctx.textAlign = "right";
    ctx.fillText(label, g.left - 7, Math.min(y, g.top + g.height - 1));
  });

  NAMES.forEach((node, i) => {
    const x = Math.round(g.left + i * g.lane) + 0.5;
    const here = present.has(node);
    const gone = change?.type === "remove" && change.node === node;
    ctx.strokeStyle = colors.line;
    ctx.beginPath();
    ctx.moveTo(x, g.top - 18);
    ctx.lineTo(x, g.top + g.height);
    ctx.stroke();
    if (here) {
      ctx.globalAlpha = p.picked && p.picked !== node ? 0.03 : 0.07;
      ctx.fillStyle = colors.nodes[node]!;
      ctx.fillRect(x + 2.5, g.top + 0.5, g.lane - 5, g.height - 1);
    }
    ctx.globalAlpha = here || gone ? 1 : 0.55;
    ctx.fillStyle = here || gone ? colors.nodes[node]! : colors.muted;
    ctx.font = `600 13px ${colors.sans}`;
    ctx.textAlign = "center";
    ctx.fillText(node, x + g.lane / 2, g.top - 12);
    ctx.globalAlpha = 1;
  });
  ctx.strokeStyle = colors.line;
  ctx.strokeRect(g.left + g.width - 0.5, g.top - 18, 0, g.height + 18);

  if (moves.length) {
    ctx.globalAlpha = p.lit(["moved"]) * Math.min(0.5, 70 / moves.length + 0.05) * p.t;
    ctx.strokeStyle = colors.moved;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (const m of moves) {
      const copy = after.holders[m.key]!.indexOf(m.to);
      const [x0, y] = place(g, m.key, m.from, Math.max(0, before.holders[m.key]!.indexOf(m.from)));
      const [x1] = place(g, m.key, m.to, copy);
      ctx.moveTo(x0, y);
      ctx.lineTo(x0 + (x1 - x0) * p.t, y);
    }
    ctx.stroke();
    ctx.globalAlpha = p.lit(["moved"]) * (moves.length > 500 ? 0.35 : 0.75) * p.t;
    ctx.lineWidth = 0.8;
    for (const m of moves) {
      const [x0, y] = place(g, m.key, m.from, Math.max(0, before.holders[m.key]!.indexOf(m.from)));
      ctx.beginPath();
      ctx.arc(x0, y, small ? 1.1 : 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  const source = new Map(moves.map((m) => [`${m.key}${m.to}`, m.from]));
  const keys = p.lit(["keys"]);
  const movedKeys = p.lit(["keys", "moved"]);
  after.holders.forEach((holders, i) => {
    holders.forEach((node, copy) => {
      const from = moved.has(i) ? source.get(`${i}${node}`) : undefined;
      let [x, y] = place(g, i, node, copy);
      if (from && p.t < 1) x = place(g, i, from, 0)[0] + (x - place(g, i, from, 0)[0]) * p.t;
      const range = p.inRange(i);
      const mine = !p.picked || p.picked === node;
      ctx.globalAlpha = range ? 1 : (from ? movedKeys : keys) * (mine ? 1 : 0.22) * (copy ? 0.8 : 1);
      ctx.beginPath();
      const base = small ? 0.95 : 1.25;
      ctx.arc(x, y, range ? 3.4 : from ? base * 1.45 : copy ? base * 1.15 : base, 0, Math.PI * 2);
      const tone = range ? colors.cyan : from ? colors.moved : rgba(colors.text, 0.78);
      if (copy && !range) {
        ctx.strokeStyle = tone;
        ctx.lineWidth = 0.8;
        ctx.stroke();
      } else {
        ctx.fillStyle = tone;
        ctx.fill();
      }
    });
  });

  const alpha = p.lit(["walk", "copies"]);
  const holders = after.holders[p.key]!;
  const y = place(g, p.key, holders[0]!)[1];
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = colors.cyan;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  ctx.beginPath();
  ctx.moveTo(g.left - 4, y);
  ctx.lineTo(g.left + g.width * p.walk, y);
  ctx.stroke();
  ctx.setLineDash([]);
  holders.forEach((node, copy) => {
    const [x] = place(g, p.key, node, copy);
    const many = holders.length > 1;
    ctx.beginPath();
    ctx.arc(x, y, many ? 7.5 : 5, 0, Math.PI * 2);
    ctx.fillStyle = colors.cyan;
    ctx.fill();
    ctx.strokeStyle = colors.bg;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (many) {
      ctx.fillStyle = colors.bg;
      ctx.font = `600 11px ${colors.sans}`;
      ctx.textAlign = "center";
      ctx.fillText(String(copy + 1), x, y + 0.5);
    }
  });
  ctx.globalAlpha = 1;
}
