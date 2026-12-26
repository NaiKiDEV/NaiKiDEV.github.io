import { KEYS } from "./cluster.ts";
import type { Paint } from "./drawing.ts";
import { rgba } from "./palette.ts";
import { SLOTS } from "./placement.ts";
import type { Surface } from "./surface.ts";

const COLUMNS = 16;
const LINES = SLOTS / COLUMNS;

const members: readonly (readonly number[])[] = (() => {
  const out: number[][] = Array.from({ length: SLOTS }, () => []);
  KEYS.forEach((k, i) => out[k.hash % SLOTS]!.push(i));
  return out;
})();

interface Geometry {
  readonly left: number;
  readonly top: number;
  readonly cw: number;
  readonly ch: number;
}

function geometry(width: number, height: number): Geometry {
  const left = 30;
  const top = 2;
  return { left, top, cw: (width - left - 1) / COLUMNS, ch: (height - top - 4) / LINES };
}

export function nearestInSlots(p: Paint, width: number, height: number, x: number, y: number): number {
  const g = geometry(width, height);
  const col = Math.min(COLUMNS - 1, Math.max(0, Math.floor((x - g.left) / g.cw)));
  const line = Math.min(LINES - 1, Math.max(0, Math.floor((y - g.top) / g.ch)));
  const keys = members[line * COLUMNS + col]!;
  const at = keys.indexOf(p.key);
  return keys[(at + 1) % Math.max(1, keys.length)] ?? p.key;
}

export function drawSlots(s: Surface, p: Paint): void {
  const { ctx, colors } = s;
  const g = geometry(s.width, s.height);
  const { after, before } = p.view;
  const narrow = g.cw < 22;
  const pitch = narrow ? 2.7 : 4;
  const dot = narrow ? 0.85 : 1.3;
  const across = Math.floor((g.cw - 5) / pitch);
  const own = KEYS[p.key]!.hash % SLOTS;

  ctx.textBaseline = "middle";
  for (let line = 0; line < LINES; line++) {
    ctx.font = `11px ${colors.mono}`;
    ctx.fillStyle = colors.muted;
    ctx.textAlign = "right";
    ctx.fillText(String(line * COLUMNS), g.left - 6, g.top + line * g.ch + 11);
  }

  for (let slot = 0; slot < SLOTS; slot++) {
    const x = g.left + (slot % COLUMNS) * g.cw;
    const y = g.top + Math.floor(slot / COLUMNS) * g.ch;
    const node = after.table[slot]!;
    const was = before.table[slot]!;
    const moved = node !== was;
    const mine = !p.picked || p.picked === node ? 1 : 0.3;
    const tint = colors.nodes[node]!;
    ctx.globalAlpha = p.lit(["arcs"]) * mine * 0.11;
    ctx.fillStyle = tint;
    ctx.fillRect(x + 1, y + 1, g.cw - 2, g.ch - 2);
    if (moved) {
      ctx.globalAlpha = p.lit(["arcs", "moved"]) * mine * p.t;
      ctx.strokeStyle = colors.moved;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 1.5, y + 1.5, g.cw - 3, g.ch - 3);
    }
    ctx.globalAlpha = p.lit(["arcs"]) * mine;
    ctx.fillStyle = tint;
    ctx.font = `600 ${narrow ? 11 : 12}px ${colors.sans}`;
    ctx.textAlign = "left";
    ctx.fillText(moved && p.t < 0.5 ? was : node, x + 4, y + (narrow ? 9 : 11));
    ctx.globalAlpha = p.lit(moved ? ["keys", "moved"] : ["keys"]) * mine;
    ctx.fillStyle = moved && p.t > 0.3 ? colors.moved : rgba(colors.text, 0.78);
    ctx.beginPath();
    members[slot]!.forEach((_, i) => {
      const dx = x + 4 + dot + (i % across) * pitch;
      const dy = y + (narrow ? 17 : 22) + Math.floor(i / across) * pitch;
      if (dy > y + g.ch - 3) return;
      ctx.moveTo(dx + dot, dy);
      ctx.arc(dx, dy, dot, 0, Math.PI * 2);
    });
    ctx.fill();
    for (const i of members[slot]!) {
      if (!p.inRange(i)) continue;
      const n = members[slot]!.indexOf(i);
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors.cyan;
      ctx.beginPath();
      ctx.arc(x + 4 + dot + (n % across) * pitch, y + (narrow ? 17 : 22) + Math.floor(n / across) * pitch, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const x = g.left + (own % COLUMNS) * g.cw;
  const y = g.top + Math.floor(own / COLUMNS) * g.ch;
  ctx.globalAlpha = p.lit(["walk"]);
  ctx.strokeStyle = colors.cyan;
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, g.cw, g.ch);
  const n = members[own]!.indexOf(p.key);
  ctx.fillStyle = colors.cyan;
  ctx.beginPath();
  ctx.arc(x + 4 + dot + (n % across) * pitch, y + (narrow ? 17 : 22) + Math.floor(n / across) * pitch, narrow ? 2.2 : 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}
