import type { Rect } from "./ink.ts";
import { TAPE_FOOT, TAPE_HEAD } from "./tape.ts";

export interface PathLayout {
  readonly pages: readonly Rect[];
  readonly names: boolean;
  readonly map: Rect;
  readonly slips: readonly Rect[];
  readonly cut: number;
  readonly tape: Rect;
}

const CUT_GAP = 26;

export function pageStrip(tokens: readonly number[], x: number, y: number, width: number, height: number, gap: number): Rect[] {
  const w = (width - gap * (tokens.length - 1)) / tokens.length;
  const longest = Math.max(...tokens);
  return tokens.map((n, i) => ({ x: x + i * (w + gap), y, w, h: (n / longest) * height }));
}

export function pathLayout(width: number, height: number, tokens: readonly number[], k: number, compact: boolean): PathLayout {
  const names = !compact;
  const nameRoom = names ? 34 : 2;
  const threads = compact ? 24 : 34;
  const tapeH = compact ? 22 : 28;
  const drop = TAPE_HEAD + (compact ? 10 : 22);
  const fixed = nameRoom + threads * 2 + drop + tapeH + TAPE_FOOT;
  const room = height - fixed;
  const pageH = room * (compact ? 0.2 : 0.21);
  const mapH = room * (compact ? 0.45 : 0.43);
  const slipH = room - pageH - mapH;
  const pages = pageStrip(tokens, 0, nameRoom, width - 4, pageH, compact ? 4 : 7);
  const map: Rect = { x: 0, y: nameRoom + pageH + threads, w: width, h: mapH };
  const top = map.y + map.h + threads;
  const gap = compact ? 4 : 8;
  const w = (width - CUT_GAP - gap * (k - 1)) / (k + 1);
  const slips: Rect[] = Array.from({ length: k + 1 }, (_, i) => ({ x: i < k ? i * (w + gap) : width - w, y: top, w, h: slipH }));
  const cut = slips[k - 1].x + w + CUT_GAP / 2;
  return { pages, names, map, slips, cut, tape: { x: 0, y: top + slipH + drop, w: width, h: tapeH } };
}
