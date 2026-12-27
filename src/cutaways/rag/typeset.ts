import { flow, type Face, type FlowWord, type Measure } from "./flow.ts";

export interface SheetWord {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly face: Face;
  readonly x: number;
  readonly w: number;
  readonly dy: number;
  readonly line: number;
}

export type LineKind = "title" | "heading" | "text" | "item" | "row";

export interface SheetLine {
  readonly first: number;
  readonly last: number;
  readonly y: number;
  readonly h: number;
  readonly kind: LineKind;
  readonly bullet: boolean;
  readonly scale: number;
}

export interface Sheet {
  readonly words: readonly SheetWord[];
  readonly lines: readonly SheetLine[];
  readonly width: number;
  readonly height: number;
  readonly lead: number;
}

const COLUMN_GAP = 14;

function tokensOf(text: string, start: number, end: number, face: Face): FlowWord[] {
  return [...text.slice(start, end).matchAll(/\S+/g)].map((m) => ({ text: m[0], start: start + m.index, end: start + m.index + m[0].length, face }));
}

function cellsOf(text: string, start: number, end: number): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let from = start + 1;
  for (let i = start + 1; i < end; i++) {
    if (text[i] !== "|") continue;
    out.push({ start: from, end: i });
    from = i + 1;
  }
  return out;
}

export function columnWidths(natural: readonly number[], room: number): number[] {
  const total = natural.reduce((a, b) => a + b, 0);
  if (total <= room) return [...natural];
  const out = natural.map(() => 0);
  let open = natural.map((_, i) => i);
  let left = room;
  while (open.length) {
    const share = left / open.length;
    const small = open.filter((i) => natural[i] <= share);
    if (!small.length) {
      for (const i of open) out[i] = share;
      break;
    }
    for (const i of small) {
      out[i] = natural[i];
      left -= natural[i];
    }
    open = open.filter((i) => !small.includes(i));
  }
  return out;
}

export function typeset(text: string, width: number, lead: number, measure: Measure, scaleAt: (at: number) => number = () => 1): Sheet {
  const words: SheetWord[] = [];
  const lines: SheetLine[] = [];
  let y = 0;
  let pos = 0;
  let pendingGap = 0;
  let table: { widths: number[]; until: number } | null = null;
  let scale = 1;
  const sized: Measure = (t, face) => measure(t, face) * scale;

  const push = (items: readonly { word: FlowWord; x: number; w: number; dy: number }[], h: number, kind: LineKind, bullet = false): void => {
    const first = words.length;
    for (const it of items) words.push({ text: it.word.text, start: it.word.start, end: it.word.end, face: it.word.face, x: it.x, w: it.w, dy: it.dy, line: lines.length });
    lines.push({ first, last: words.length, y, h, kind, bullet, scale });
    y += h;
  };

  const paragraph = (list: readonly FlowWord[], kind: LineKind, h: number, x0: number, hang: number, bullet: boolean): void => {
    const placed = flow(list, width - x0, sized, hang);
    const count = placed.length ? placed[placed.length - 1].line + 1 : 0;
    for (let l = 0; l < count; l++)
      push(
        placed.filter((p) => p.line === l).map((p) => ({ word: p, x: p.x + x0, w: p.w, dy: 0 })),
        h,
        kind,
        bullet && l === 0,
      );
  };

  while (pos < text.length) {
    const nl = text.indexOf("\n", pos);
    const end = nl === -1 ? text.length : nl;
    const raw = text.slice(pos, end);
    scale = raw.startsWith("#") ? 1 : scaleAt(pos);
    if (!raw.trim()) {
      pendingGap = lines.length ? 0.46 : 0;
    } else if (raw.startsWith("|")) {
      y += pendingGap * lead;
      pendingGap = 0;
      if (!table || pos >= table.until) {
        const natural: number[] = [];
        let at = pos;
        while (at < text.length && text[at] === "|") {
          const stop = text.indexOf("\n", at) === -1 ? text.length : text.indexOf("\n", at);
          if (!/^\|[-| ]+\|?$/.test(text.slice(at, stop)))
            cellsOf(text, at, stop).forEach((c, i) => {
              const w = tokensOf(text, c.start, c.end, "body").reduce((n, t) => n + t.text.length, 0);
              if (w) natural[i] = Math.max(natural[i] ?? 0, sized(text.slice(c.start, c.end).trim(), "body") + 1);
              else natural[i] = natural[i] ?? 0;
            });
          at = stop + 1;
        }
        table = { widths: columnWidths(natural, width - COLUMN_GAP * (natural.length - 1)), until: at };
      }
      if (!/^\|[-| ]+\|?$/.test(raw)) {
        const items: { word: FlowWord; x: number; w: number; dy: number }[] = [];
        let deepest = 0;
        let x = 0;
        cellsOf(text, pos, end).forEach((c, i) => {
          const placed = flow(tokensOf(text, c.start, c.end, "body"), table!.widths[i] + 0.5, sized);
          for (const p of placed) items.push({ word: p, x: x + p.x, w: p.w, dy: p.line * lead * scale });
          deepest = Math.max(deepest, placed.length ? placed[placed.length - 1].line : 0);
          x += table!.widths[i] + COLUMN_GAP;
        });
        push(items, (deepest + 1) * lead * scale, "row");
      }
    } else {
      const heading = /^(#{1,6}) /.exec(raw);
      y += (heading && lines.length ? Math.max(pendingGap, 0.62) : pendingGap) * lead;
      pendingGap = 0;
      if (heading) {
        const title = heading[1].length === 1;
        paragraph(tokensOf(text, pos + heading[0].length, end, title ? "title" : "strong"), title ? "title" : "heading", lead * (title ? 1.36 : 1.04), 0, 0, false);
      } else if (raw.startsWith("- ")) {
        paragraph(tokensOf(text, pos + 2, end, "body"), "item", lead * scale, 11 * scale, 0, true);
      } else if (/^\d+\. /.test(raw)) {
        paragraph(tokensOf(text, pos, end, "body"), "item", lead * scale, 0, 15 * scale, false);
      } else {
        paragraph(tokensOf(text, pos, end, "body"), "text", lead * scale, 0, 0, false);
      }
    }
    if (nl === -1) break;
    pos = nl + 1;
  }
  return { words, lines, width, height: y, lead };
}

export function wordAt(sheet: Sheet, char: number): number {
  let lo = 0;
  let hi = sheet.words.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sheet.words[mid].start < char) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
