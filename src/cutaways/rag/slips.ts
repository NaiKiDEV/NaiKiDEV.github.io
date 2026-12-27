import { lerp } from "./motion.ts";
import type { Sheet } from "./typeset.ts";

export interface Cut {
  readonly from: number;
  readonly to: number;
  readonly open: number;
  readonly added: number;
}

export interface SlipBox {
  readonly from: number;
  readonly to: number;
  readonly shift: number;
  readonly first: number;
  readonly last: number;
  readonly left: number | null;
  readonly right: number | null;
  readonly top: number;
  readonly bottom: number;
  readonly added: number;
}

export interface Pt {
  readonly x: number;
  readonly y: number;
}

export interface SlipSizes {
  readonly gap: number;
  readonly pad: number;
}

function spread(cuts: readonly Cut[], count: number): Cut[] {
  const m = cuts.length;
  if (m === count || m === 0) return [...cuts];
  let group = -1;
  return Array.from({ length: count }, (_, j) => {
    const g = Math.floor((j * m) / count);
    const c = cuts[g];
    if (g !== group) {
      group = g;
      return c;
    }
    return { from: c.to, to: c.to, open: 0, added: 0 };
  });
}

export function blendCuts(a: readonly Cut[], b: readonly Cut[], t: number): Cut[] {
  if (t >= 1 || a.length === 0) return [...b];
  const n = Math.max(a.length, b.length);
  const from = spread(a, n);
  const to = spread(b, n);
  return from.map((c, j) => ({
    from: Math.round(lerp(c.from, to[j].from, t)),
    to: Math.round(lerp(c.to, to[j].to, t)),
    open: lerp(c.open, to[j].open, t),
    added: lerp(c.added, to[j].added, t),
  }));
}

export function placeSlips(sheet: Sheet, cuts: readonly Cut[], sizes: SlipSizes): { boxes: SlipBox[]; height: number } {
  const { words, lines } = sheet;
  const boxes: SlipBox[] = [];
  let previous: SlipBox | null = null;
  for (const c of cuts) {
    if (c.to <= c.from) continue;
    const start = words[c.from];
    const end = words[c.to - 1];
    const first = start.line;
    const last = end.line;
    const left = c.from > lines[first].first ? start.x : null;
    const right = c.to < lines[last].last ? end.x + end.w : null;
    const above = c.added * sheet.lead;
    let shift = above;
    if (previous) {
      const gap = sizes.gap * c.open + sizes.pad * 2 * Math.min(1, c.open);
      if (c.from >= previous.to) shift = previous.shift + gap + above;
      else {
        const p: SlipBox = previous;
        const locks = p.right !== null && left !== null && left >= p.right;
        const line = lines[p.last];
        shift = p.shift + line.y + (locks ? 0 : line.h) + sizes.gap + sizes.pad * 2 + above - lines[first].y;
      }
    }
    previous = {
      from: c.from,
      to: c.to,
      shift,
      first,
      last,
      left,
      right,
      top: lines[first].y + shift - above - sizes.pad,
      bottom: lines[last].y + lines[last].h + shift + sizes.pad,
      added: c.added,
    };
    boxes.push(previous);
  }
  return { boxes, height: previous ? previous.bottom : 0 };
}

const CUT = 1.2;

export function slipOutline(sheet: Sheet, box: SlipBox, pad: number): Pt[] {
  const l = -pad;
  const r = sheet.width + pad;
  const top = box.top;
  const { bottom } = box;
  const firstBottom = sheet.lines[box.first].y + sheet.lines[box.first].h + box.shift;
  const lastTop = sheet.lines[box.last].y + box.shift;
  const x0 = box.left === null ? l : box.left - CUT;
  const x1 = box.right === null ? r : box.right + CUT;
  if (box.first === box.last) {
    return [
      { x: x0, y: top },
      { x: x1, y: top },
      { x: x1, y: bottom },
      { x: x0, y: bottom },
    ];
  }
  const out: Pt[] = [
    { x: x0, y: top },
    { x: r, y: top },
  ];
  if (box.right === null) out.push({ x: r, y: bottom });
  else out.push({ x: r, y: lastTop }, { x: x1, y: lastTop }, { x: x1, y: bottom });
  out.push({ x: l, y: bottom });
  if (box.left === null) return out;
  out.push({ x: l, y: firstBottom }, { x: x0, y: firstBottom });
  return out;
}
