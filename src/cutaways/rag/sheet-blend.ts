import { lerp } from "./motion.ts";
import type { Sheet, SheetLine, SheetWord } from "./typeset.ts";

function edge(sheet: Sheet, word: number, shared: boolean): number {
  const line = sheet.lines[sheet.words[word].line];
  return shared ? line.y + ((word - line.first) / (line.last - line.first)) * line.h : line.y;
}

export function blendSheets(a: Sheet, b: Sheet, t: number): Sheet {
  if (t >= 1 || a === b) return b;
  const tops: number[] = [];
  const lines = b.lines.map((l): SheetLine => {
    const from = a.lines[a.words[l.first].line];
    const to = a.lines[a.words[l.last - 1].line];
    const top = edge(a, l.first, l.first !== from.first);
    tops.push(top);
    const bottom = l.last === to.last ? to.y + to.h : edge(a, l.last, true);
    return { ...l, y: lerp(top, l.y, t), h: lerp(bottom - top, l.h, t), scale: lerp(from.scale, l.scale, t) };
  });
  const words = b.words.map((w, i): SheetWord => {
    const o = a.words[i];
    const dy = a.lines[o.line].y + o.dy - tops[w.line];
    if (o.x === w.x && o.w === w.w && dy === w.dy) return w;
    return { ...w, x: lerp(o.x, w.x, t), w: lerp(o.w, w.w, t), dy: lerp(dy, w.dy, t) };
  });
  return { ...b, words, lines };
}
