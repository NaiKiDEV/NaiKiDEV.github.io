import { SPACE } from "../hashing/hash.ts";
import { KEYS, NAMES } from "./cluster.ts";
import type { Paint } from "./drawing.ts";
import { rgba } from "./palette.ts";
import { segments, type Segment } from "./placement.ts";
import type { Surface } from "./surface.ts";

const TURN = Math.PI * 2;

interface Geometry {
  readonly cx: number;
  readonly cy: number;
  readonly rim: number;
  readonly band: number;
  readonly track: number;
  readonly top: number;
  readonly hub: number;
  readonly names: number;
  readonly cell: number;
  readonly dot: number;
}

function geometry(width: number, height: number): Geometry {
  const half = Math.min(width, height) / 2;
  const narrow = half < 170;
  const rim = half - (narrow ? 26 : 48);
  const band = narrow ? 5 : 7;
  const top = rim - band - (narrow ? 3 : 6);
  const track = (top - (narrow ? 16 : 48)) / NAMES.length;
  return {
    cx: width / 2,
    cy: height / 2,
    rim,
    band,
    track,
    top,
    hub: top - track * NAMES.length,
    names: half - 8,
    cell: narrow ? 1.9 : 3.1,
    dot: narrow ? 0.68 : 0.95,
  };
}

function angle(at: number): number {
  return (at / SPACE) * TURN - Math.PI / 2;
}

function trackRadius(g: Geometry, node: string): number {
  return g.top - g.track * (NAMES.indexOf(node as (typeof NAMES)[number]) + 0.5);
}

interface Corona {
  readonly id: string;
  readonly radius: Float32Array;
}

let corona: Corona = { id: "", radius: new Float32Array(0) };

function stack(g: Geometry): Float32Array {
  const id = `${g.rim}|${g.cell}`;
  if (corona.id === id) return corona.radius;
  const bins = Math.floor((TURN * (g.rim + 6)) / g.cell);
  const height = new Array<number>(bins).fill(0);
  const radius = new Float32Array(KEYS.length);
  KEYS.forEach((k, i) => {
    const bin = Math.floor((k.hash / SPACE) * bins);
    radius[i] = g.rim + 6 + height[bin]! * g.cell;
    height[bin]!++;
  });
  corona = { id, radius };
  return radius;
}

let cached: { view: unknown; parts: Segment[] } = { view: null, parts: [] };

function parts(p: Paint): Segment[] {
  if (cached.view !== p.view) cached = { view: p.view, parts: segments(p.view.before.ring, p.view.after.ring) };
  return cached.parts;
}

export function nearestOnDisc(width: number, height: number, x: number, y: number): number {
  const g = geometry(width, height);
  const at = (((Math.atan2(y - g.cy, x - g.cx) + Math.PI / 2 + TURN) % TURN) / TURN) * SPACE;
  let best = 0;
  let gap = Infinity;
  KEYS.forEach((k, i) => {
    const d = Math.abs(k.hash - at);
    const near = Math.min(d, SPACE - d);
    if (near < gap) {
      gap = near;
      best = i;
    }
  });
  return best;
}

export function drawDisc(s: Surface, p: Paint): void {
  const { ctx, colors } = s;
  const g = geometry(s.width, s.height);
  const { after, change } = p.view;
  const lit = p.lit;
  const present = new Set([...after.nodes, ...(change ? [change.node] : [])]);
  const list = parts(p);
  const few = after.ring.length <= 14;
  const arcs = lit(["arcs"]);

  const ringPath = (r: number, items: readonly Segment[], sweep = 1): void => {
    ctx.beginPath();
    for (const q of items) {
      const to = angle(q.to);
      const from = angle(q.to - (q.to - q.from) * sweep);
      ctx.moveTo(g.cx + Math.cos(from) * r, g.cy + Math.sin(from) * r);
      ctx.arc(g.cx, g.cy, r, from, to);
    }
  };

  ctx.lineWidth = 1;
  for (const node of NAMES) {
    const r = trackRadius(g, node);
    ctx.globalAlpha = present.has(node) ? 1 : 0.55;
    ctx.strokeStyle = colors.line;
    ctx.beginPath();
    ctx.arc(g.cx, g.cy, r, 0, TURN);
    ctx.stroke();
  }

  for (const node of present) {
    const r = trackRadius(g, node);
    const tint = colors.nodes[node]!;
    const quiet = p.picked && p.picked !== node ? 0.32 : 1;
    const kept = list.filter((q) => q.now === node && q.was === node);
    const gained = list.filter((q) => q.now === node && q.was !== node);
    const lost = list.filter((q) => q.was === node && q.now !== node);

    ctx.globalAlpha = arcs * quiet * 0.9;
    ctx.strokeStyle = tint;
    ctx.lineWidth = g.track - 3;
    ringPath(r, kept);
    ctx.stroke();
    ctx.lineWidth = g.band;
    ringPath(g.rim - g.band / 2, kept);
    ctx.stroke();

    ctx.globalAlpha = lit(["arcs", "moved"]) * quiet * 0.95;
    ctx.strokeStyle = colors.moved;
    ctx.lineWidth = g.track - 3;
    ringPath(r, gained, p.t);
    ctx.stroke();
    ctx.strokeStyle = tint;
    ctx.globalAlpha = arcs * quiet * 0.9;
    ctx.lineWidth = g.band;
    ringPath(g.rim - g.band / 2, gained);
    ctx.stroke();

    if (lost.length) {
      const coarse = after.ring.length <= 90;
      ctx.globalAlpha = lit(["moved"]) * quiet * p.t * (coarse ? 0.9 : 0.4);
      ctx.strokeStyle = colors.moved;
      if (coarse) {
        ctx.lineWidth = 1;
        const w = (g.track - 4) / 2;
        for (const q of lost) {
          const a = angle(q.from);
          const b = angle(q.to);
          ctx.beginPath();
          ctx.arc(g.cx, g.cy, r + w, a, b);
          ctx.arc(g.cx, g.cy, r - w, b, a, true);
          ctx.closePath();
          ctx.stroke();
        }
      } else {
        ctx.lineWidth = 1.5;
        ringPath(r, lost);
        ctx.stroke();
      }
    }
  }

  const points = lit(["points"]);
  if (after.ring.length <= 90) {
    for (const q of after.ring) {
      const a = angle(q.at);
      const [c, n] = [Math.cos(a), Math.sin(a)];
      ctx.globalAlpha = points * (p.picked && p.picked !== q.node ? 0.4 : 1);
      ctx.strokeStyle = colors.bg;
      ctx.lineWidth = few ? 5 : 4;
      ctx.beginPath();
      ctx.moveTo(g.cx + c * (g.rim - g.band), g.cy + n * (g.rim - g.band));
      ctx.lineTo(g.cx + c * (few ? g.names - 9 : g.rim + 3), g.cy + n * (few ? g.names - 9 : g.rim + 3));
      ctx.stroke();
      ctx.strokeStyle = few ? colors.text : colors.nodes[q.node]!;
      ctx.lineWidth = few ? 1.5 : 1.6;
      ctx.beginPath();
      ctx.moveTo(g.cx + c * (g.rim - g.band - 2), g.cy + n * (g.rim - g.band - 2));
      ctx.lineTo(g.cx + c * (few ? g.names - 9 : g.rim + 3), g.cy + n * (few ? g.names - 9 : g.rim + 3));
      ctx.stroke();
      if (few) {
        ctx.font = `600 13px ${colors.sans}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.strokeStyle = colors.bg;
        ctx.lineWidth = 4;
        ctx.lineJoin = "round";
        ctx.strokeText(q.node, g.cx + c * g.names, g.cy + n * g.names + 0.5);
        ctx.fillStyle = points === 1 && p.has("points") ? colors.cyan : colors.nodes[q.node]!;
        ctx.fillText(q.node, g.cx + c * g.names, g.cy + n * g.names + 0.5);
      }
    }
  }

  if (after.ring.length > 90 && p.has("points")) {
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colors.cyan;
    ctx.lineWidth = Math.min(1.4, (TURN * g.rim) / after.ring.length / 2);
    ctx.beginPath();
    for (const q of after.ring) {
      const a = angle(q.at);
      const [c, n] = [Math.cos(a), Math.sin(a)];
      ctx.moveTo(g.cx + c * (g.rim - g.band), g.cy + n * (g.rim - g.band));
      ctx.lineTo(g.cx + c * (g.rim + 3), g.cy + n * (g.rim + 3));
    }
    ctx.stroke();
  }

  const radius = stack(g);
  const keys = lit(["keys"]);
  const movedKeys = lit(["keys", "moved"]);
  const limited = after.settings.limit > 0;
  ctx.lineWidth = 0.9;
  KEYS.forEach((k, i) => {
    const a = angle(k.hash);
    const x = g.cx + Math.cos(a) * radius[i]!;
    const y = g.cy + Math.sin(a) * radius[i]!;
    const moved = p.view.moved.has(i);
    const mine = !p.picked || after.holders[i]!.includes(p.picked);
    const range = p.inRange(i);
    ctx.globalAlpha = (moved ? movedKeys : keys) * (mine ? 1 : 0.22);
    const passed = limited && after.steps[i]!.length > 1;
    const size = range ? g.dot * 3.4 : moved ? g.dot * (1 + 0.55 * p.t) : g.dot;
    if (range) ctx.globalAlpha = 1;
    ctx.beginPath();
    if (passed && !range) {
      const e = g.dot * 1.7;
      ctx.moveTo(x - e, y - e);
      ctx.lineTo(x + e, y + e);
      ctx.moveTo(x + e, y - e);
      ctx.lineTo(x - e, y + e);
      ctx.strokeStyle = moved && p.t > 0.3 ? colors.moved : colors.text;
      ctx.stroke();
    } else {
      ctx.arc(x, y, size, 0, TURN);
      ctx.fillStyle = range ? colors.cyan : moved && p.t > 0.3 ? colors.moved : rgba(colors.text, 0.72);
      ctx.fill();
    }
  });

  ctx.globalAlpha = 1;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const tight = g.track < 12;
  NAMES.forEach((node, i) => {
    const y = g.cy - trackRadius(g, node);
    const x = g.cx + (tight ? (i % 2 ? 5.5 : -5.5) : 0);
    ctx.fillStyle = colors.bg;
    ctx.fillRect(g.cx - (tight ? 11 : 7), y - g.track / 2 - 0.5, tight ? 22 : 14, g.track + 1);
    ctx.globalAlpha = present.has(node) ? 1 : 0.55;
    ctx.fillStyle = present.has(node) ? colors.nodes[node]! : colors.muted;
    ctx.font = `600 ${tight ? 11 : 13}px ${colors.sans}`;
    ctx.fillText(node, x, y + 0.5);
    ctx.globalAlpha = 1;
  });

  const inner = g.hub - 11;
  if (inner > 26) {
    ctx.font = `11px ${colors.mono}`;
    ctx.fillStyle = colors.muted;
    ctx.fillText("0", g.cx, g.cy - inner);
    ctx.fillText("1/4", g.cx + inner - 4, g.cy);
    ctx.fillText("1/2", g.cx, g.cy + inner);
    ctx.fillText("3/4", g.cx - inner + 4, g.cy);
    const r = Math.max(9, inner - 21);
    ctx.strokeStyle = colors.muted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(g.cx, g.cy, r, -Math.PI * 0.45, Math.PI * 0.28);
    ctx.stroke();
    const e = Math.PI * 0.28;
    const ex = g.cx + Math.cos(e) * r;
    const ey = g.cy + Math.sin(e) * r;
    ctx.beginPath();
    ctx.moveTo(ex + 4.5, ey - 1.5);
    ctx.lineTo(ex - 0.5, ey + 0.5);
    ctx.lineTo(ex - 0.5, ey - 5);
    ctx.stroke();
  }

  drawWalk(s, p, g);
}

function drawWalk(s: Surface, p: Paint, g: Geometry): void {
  const { ctx, colors } = s;
  const { after } = p.view;
  const key = KEYS[p.key]!;
  const steps = after.steps[p.key]!;
  const alpha = p.lit(["walk", "copies"]);
  const end = after.ring[steps[steps.length - 1]!.point]!.at;
  const total = (end - key.hash + SPACE) % SPACE;
  const reached = total * p.walk;
  const start = angle(key.hash);
  const r = g.rim + 2;
  const out = g.names - 15;

  ctx.globalAlpha = alpha;
  ctx.strokeStyle = colors.bg;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(g.cx + Math.cos(start) * r, g.cy + Math.sin(start) * r);
  ctx.lineTo(g.cx + Math.cos(start) * out, g.cy + Math.sin(start) * out);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(g.cx, g.cy, r, start, start + (reached / SPACE) * TURN);
  ctx.stroke();

  ctx.strokeStyle = colors.cyan;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(g.cx + Math.cos(start) * out, g.cy + Math.sin(start) * out);
  ctx.lineTo(g.cx + Math.cos(start) * r, g.cy + Math.sin(start) * r);
  ctx.arc(g.cx, g.cy, r, start, start + (reached / SPACE) * TURN);
  ctx.stroke();
  ctx.fillStyle = colors.cyan;
  ctx.beginPath();
  ctx.arc(g.cx + Math.cos(start) * out, g.cy + Math.sin(start) * out, 4.5, 0, TURN);
  ctx.fill();

  let copy = 0;
  const many = after.holders[p.key]!.length > 1;
  for (const step of steps) {
    const at = after.ring[step.point]!.at;
    const there = (at - key.hash + SPACE) % SPACE <= reached + 1;
    if (step.kind === "copy") copy++;
    if (!there) continue;
    const a = angle(at);
    const [c, n] = [Math.cos(a), Math.sin(a)];
    if (step.kind !== "copy") {
      const x = g.cx + c * r;
      const y = g.cy + n * r;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, TURN);
      ctx.fillStyle = colors.bg;
      ctx.fill();
      ctx.strokeStyle = colors.cyan;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      if (step.kind === "full") {
        ctx.beginPath();
        ctx.moveTo(x - 2.4, y - 2.4);
        ctx.lineTo(x + 2.4, y + 2.4);
        ctx.moveTo(x + 2.4, y - 2.4);
        ctx.lineTo(x - 2.4, y + 2.4);
        ctx.stroke();
      }
      continue;
    }
    const to = trackRadius(g, step.node);
    ctx.strokeStyle = colors.bg;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(g.cx + c * r, g.cy + n * r);
    ctx.lineTo(g.cx + c * to, g.cy + n * to);
    ctx.stroke();
    ctx.strokeStyle = colors.cyan;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(g.cx + c * (r + 1), g.cy + n * (r + 1));
    ctx.lineTo(g.cx + c * to, g.cy + n * to);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(g.cx + c * to, g.cy + n * to, 8, 0, TURN);
    ctx.fillStyle = colors.cyan;
    ctx.fill();
    ctx.strokeStyle = colors.bg;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = colors.bg;
    ctx.font = `600 11px ${colors.sans}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(many ? String(copy) : step.node, g.cx + c * to, g.cy + n * to + 0.5);
  }
  ctx.globalAlpha = 1;
}
