import { NAMES, transfers, type View } from "./cluster.ts";
import { count } from "./explain.ts";
import type { Surface } from "./surface.ts";

export interface MovesPaint {
  readonly view: View;
  readonly picked: string | null;
  readonly focused: boolean;
  readonly alpha: number;
  readonly t: number;
}

export function drawMoves(s: Surface, p: MovesPaint): void {
  if (!s.ready) return;
  const { ctx, colors } = s;
  s.clear();
  const left = 58;
  const top = 31;
  const cw = Math.min(46, (s.width - left - 1) / NAMES.length);
  const ch = Math.min(34, (s.height - top - 1) / NAMES.length);
  const all = transfers(p.view);
  const most = Math.max(...all.values());
  const { before, after } = p.view;
  ctx.textBaseline = "middle";
  ctx.globalAlpha = p.alpha;
  ctx.font = `11px ${colors.sans}`;
  ctx.fillStyle = colors.muted;
  ctx.textAlign = "left";
  ctx.fillText("After", left + 4, 7);
  ctx.fillText("Before", 0, top + ch / 2);

  NAMES.forEach((node, i) => {
    ctx.font = `600 12px ${colors.sans}`;
    ctx.textAlign = "center";
    ctx.globalAlpha = p.alpha * (after.nodes.includes(node) ? 1 : 0.45);
    ctx.fillStyle = after.nodes.includes(node) ? colors.nodes[node]! : colors.muted;
    ctx.fillText(node, left + (i + 0.5) * cw, 22);
    ctx.globalAlpha = p.alpha * (before.nodes.includes(node) ? 1 : 0.45);
    ctx.fillStyle = before.nodes.includes(node) ? colors.nodes[node]! : colors.muted;
    ctx.fillText(node, left - 10, top + (i + 0.5) * ch);
  });

  ctx.globalAlpha = p.alpha;
  ctx.strokeStyle = colors.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i <= NAMES.length; i++) {
    const x = Math.round(left + i * cw) + 0.5;
    const y = Math.round(top + i * ch) + 0.5;
    ctx.moveTo(x, top);
    ctx.lineTo(x, top + ch * NAMES.length);
    ctx.moveTo(left, y);
    ctx.lineTo(left + cw * NAMES.length, y);
  }
  ctx.stroke();

  NAMES.forEach((from, j) => {
    NAMES.forEach((to, i) => {
      const n = all.get(from + to) ?? 0;
      const x = left + (i + 0.5) * cw;
      const y = top + (j + 0.5) * ch;
      const stays = from === to;
      const quiet = p.picked && p.picked !== from && p.picked !== to ? 0.3 : 1;
      if (!n) {
        if (!before.nodes.includes(from) || !after.nodes.includes(to)) return;
        ctx.globalAlpha = p.alpha * quiet * 0.6;
        ctx.fillStyle = colors.lineStrong;
        ctx.beginPath();
        ctx.arc(x, y, 1.2, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      const shown = stays ? 1 : p.t;
      ctx.globalAlpha = p.alpha * quiet * shown * (stays ? 0.14 : 0.3);
      ctx.fillStyle = stays ? colors.text : p.focused ? colors.cyan : colors.moved;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(2, Math.sqrt(n / most) * (Math.min(cw, ch) / 2 - 1.5)), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = p.alpha * quiet * shown;
      ctx.font = `11px ${colors.mono}`;
      ctx.fillStyle = stays ? colors.muted : p.focused ? colors.cyan : colors.moved;
      ctx.textAlign = "center";
      ctx.fillText(count(n), x, y + 0.5);
    });
  });
  ctx.globalAlpha = 1;
}
