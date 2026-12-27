export type Face = "body" | "strong" | "title" | "mono";

export type Measure = (text: string, face: Face) => number;

export type Mark = "answer" | "outdated" | "match" | "added" | "gap" | "number";

export interface FlowWord {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly face: Face;
  readonly mark?: Mark;
  readonly breaks?: boolean;
}

export interface Placed extends FlowWord {
  readonly x: number;
  readonly w: number;
  readonly line: number;
}

export function flow(words: readonly FlowWord[], width: number, measure: Measure, indent = 0): Placed[] {
  const out: Placed[] = [];
  let x = 0;
  let line = 0;
  let face: Face | null = null;
  for (const word of words) {
    const w = measure(word.text, word.face);
    if (face !== null && (word.breaks || x + w > width)) {
      line++;
      x = indent;
    }
    out.push({ ...word, x, w, line });
    face = word.face;
    x += w + measure(" ", face);
  }
  return out;
}

export function clipLines(words: readonly Placed[], lines: number, width: number, measure: Measure): Placed[] {
  if (lines <= 0) return [];
  const last = words[words.length - 1];
  if (!last || last.line < lines) return [...words];
  const kept = words.filter((w) => w.line < lines);
  const dots = measure("...", "body");
  while (kept.length > 1 && kept[kept.length - 1].x + kept[kept.length - 1].w + dots + 2 > width && kept[kept.length - 1].line === lines - 1) kept.pop();
  const end = kept[kept.length - 1];
  kept.push({ text: "...", start: -1, end: -1, face: "body", mark: "gap", x: end.x + end.w + 2, w: dots, line: end.line });
  return kept;
}

export interface TextWord {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly head: boolean;
  readonly line: number;
}

export function wordsOf(text: string, from: number, to: number): TextWord[] {
  const out: TextWord[] = [];
  let line = 0;
  let start = text.lastIndexOf("\n", from - 1) + 1;
  while (start < to) {
    const nl = text.indexOf("\n", start);
    const end = nl === -1 ? text.length : nl;
    const raw = text.slice(start, end);
    if (raw.trim() && !/^\|[-| ]+\|?$/.test(raw)) {
      const head = /^#{1,6} /.test(raw);
      for (const m of raw.matchAll(/\S+/g)) {
        const at = start + m.index;
        if (at + m[0].length <= from || at >= to || m[0] === "|" || (m.index === 0 && /^(#{1,6}|-)$/.test(m[0]))) continue;
        out.push({ text: m[0], start: at, end: at + m[0].length, head, line });
      }
      line++;
    }
    if (nl === -1) break;
    start = nl + 1;
  }
  return out;
}
