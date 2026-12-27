import type { Cell, Row } from "./compare.ts";
import type { Layout } from "./geometry.ts";
import { rgba } from "./palette.ts";
import type { Brush } from "./plates.ts";
import type { Scene } from "./scene.ts";

interface Heading {
  readonly text: string;
  readonly tone: "plain" | "error" | "held";
}

export interface Headings {
  readonly config: Heading;
  readonly state: Heading;
  readonly real: Heading;
}

export function drawHeads(b: Brush, l: Layout, h: Headings | null): void {
  const { ctx, colors: c } = b;
  const size = l.narrow ? 11 : 12;
  const base = l.headH - (l.narrow ? 7 : 9);
  const titles = ["Configuration", "State", "Infrastructure"];
  ctx.font = `500 ${size}px ${c.sans}`;
  ctx.fillStyle = c.text;
  if (!l.narrow) ctx.fillText("Apply order", 0, base);
  else ctx.fillText("Order", 0, base);
  l.columns.forEach((col, i) => ctx.fillText(titles[i] ?? "", col.x, base));
  if (!h || l.narrow) return;
  ctx.font = `400 11px ${c.mono}`;
  [h.config, h.state, h.real].forEach((item, i) => {
    const col = l.columns[i as 0 | 1 | 2];
    ctx.fillStyle = item.tone === "error" ? c.destroy : item.tone === "held" ? c.change : c.muted;
    ctx.fillText(item.text, col.x + col.w - item.text.length * b.char, base);
  });
}

export function drawFrames(b: Brush, l: Layout, s: Scene, width: number): void {
  const { ctx, colors: c } = b;
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 1;
  if (l.narrow) for (const y of l.bandY.slice(1)) ctx.strokeRect(0, Math.round(y) - 2.5, width, 0);
  else for (const f of l.frames) ctx.strokeRect(Math.round(f.x) + 0.5, Math.round(f.y) + 0.5, Math.round(f.w) - 1, Math.round(f.h) - 1);
  if (s.bands.length < 2) return;
  ctx.font = `400 11px ${c.mono}`;
  s.bands.forEach((band, i) => {
    const y = (l.bandY[i] ?? 0) + (l.narrow ? 13 : 15);
    ctx.fillStyle = c.text;
    const name = l.narrow ? band.name.split("/").at(-1) ?? band.name : band.name;
    ctx.fillText(name, l.columns[0].x + (l.narrow ? 2 : 11), y);
    ctx.fillStyle = c.muted;
    ctx.fillText(`serial ${band.serial}`, l.columns[1].x + (l.narrow ? 2 : 11), y);
  });
}

export function drawAddress(b: Brush, l: Layout, r: Row, y: number, alpha: number, state: Cell | null, width: number): void {
  const { ctx, colors: c } = b;
  ctx.font = `400 11px ${c.mono}`;
  const text = r.address || r.type;
  const dot = r.address ? text.lastIndexOf(".") + 1 : 0;
  const x = l.columns[0].x + 2;
  ctx.fillStyle = rgba(c.muted, alpha);
  ctx.fillText(text.slice(0, dot), x, y + 11);
  ctx.fillStyle = rgba(c.text, alpha);
  ctx.fillText(text.slice(dot), x + dot * b.char, y + 11);
  if (r.join !== "moved" || !state || state.head === r.address) return;
  ctx.fillStyle = rgba(c.change, alpha);
  const note = `was ${state.head.slice(state.head.lastIndexOf(".") + 1)}`;
  ctx.fillText(note, width - (note.length + 1) * b.char, y + 11);
}
