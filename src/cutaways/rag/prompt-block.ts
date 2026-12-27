import type { Ink, Rect } from "./ink.ts";
import type { BlockText } from "./prompt-layout.ts";
import type { Segment } from "./steps.ts";
import { drawPlaced, type PlacedStyle } from "./slip-text.ts";

export interface Squeeze {
  readonly height: number;
  readonly seam: number;
  readonly tokens: number;
}

export interface BlockLook {
  readonly lit: boolean;
  readonly size: number;
  readonly lead: number;
  readonly inset: number;
  readonly tokens: boolean;
}

function textTop(r: Rect, lines: number, lead: number): number {
  return r.y + Math.max(lines === 1 ? -1 : 1.5, Math.min(6, (r.h - lines * lead) / 2));
}

export function thinBlock(s: Segment, height: number, lead: number): boolean {
  return s.kind === "question" && height < lead + 1;
}

export function drawBlock(ink: Ink, s: Segment, r: Rect, text: BlockText, look: BlockLook, squeeze: Squeeze | null): void {
  const { p } = ink;
  const { lit, lead, size } = look;
  const source = s.kind === "source";
  const box: Rect = { x: r.x + 2, y: r.y + 1.5, w: r.w - 4, h: Math.max(2, r.h - 3) };
  const style: PlacedStyle = { size, lead, body: p.rgba(p.text, source ? 0.86 : 0.78), strong: p.text };
  ink.fill(box, p.surface);
  ink.fill(box, source ? p.rgba(p.cyan, lit ? 0.22 : 0.09) : p.rgba(p.text, lit ? 0.14 : 0.05));
  ink.box(box, source ? p.rgba(p.cyan, lit ? 1 : 0.55) : lit ? p.cyan : p.rgba(p.text, 0.34));
  const x = r.x + look.inset;
  if (thinBlock(s, r.h, lead)) {
    drawPlaced(ink, text.words.filter((w) => w.line === 0), x, r.y + r.h + 1, style);
    return;
  }
  const lines = (text.words[text.words.length - 1]?.line ?? 0) + 1;
  const extra = squeeze?.height ?? 0;
  const top = textTop({ ...r, h: r.h - extra }, lines, lead);
  if (!squeeze || extra < 1) ink.clip(lines === 1 ? { ...r, y: r.y - 1, h: r.h + 2 } : box, () => drawPlaced(ink, text.words, x, top, style));
  else {
    const seam = top + (1 + Math.round(squeeze.seam * (lines - 1))) * lead;
    ink.clip({ ...box, h: seam - box.y }, () => drawPlaced(ink, text.words, x, top, style));
    ink.clip({ ...box, y: seam + extra, h: Math.max(0, box.y + box.h - seam - extra) }, () => drawPlaced(ink, text.words, x, top + extra, style));
    ink.tile({ x: box.x + 1, y: seam, w: box.w - 2, h: extra }, "slash", p.accent);
    if (extra > 17) {
      const label = `${squeeze.tokens} repeated`;
      const w = ink.width(label, { size: 11.5, weight: 600 }) + 14;
      ink.fill({ x: x - 2, y: seam + extra / 2 - 8.5, w, h: 17 }, p.bg);
      ink.text(label, x + 5, seam + extra / 2 + 4, p.accent, { size: 11.5, weight: 600 });
    }
  }
  if (look.tokens) ink.text(String(s.tokens), box.x + box.w - 8, box.y + Math.min(14, box.h / 2 + 4), p.muted, { mono: true, size: 11, align: "right" });
}
