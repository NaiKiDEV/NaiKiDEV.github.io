import { clipLines, flow, wordsOf, type FlowWord, type Mark, type Placed, type TextWord } from "./flow.ts";
import { headerLines } from "./chunk.ts";
import { terms } from "./bm25.ts";
import type { Ink } from "./ink.ts";
import type { Run } from "./pipeline.ts";
import type { Corpus, Span } from "./types.ts";

export interface SlipTextOptions {
  readonly match: boolean;
  readonly skip: number;
  readonly headers: boolean;
  readonly stacked: boolean;
}

function sentenceStart(words: readonly TextWord[], at: number, floor: number): number {
  let i = at;
  while (i > floor && !/[.!?:;]$/.test(words[i - 1].text) && words[i - 1].line === words[i].line && !words[i - 1].head) i--;
  return i;
}

export function slipWords(corpus: Corpus, run: Run, chunk: number, o: SlipTextOptions, spans?: readonly Span[]): FlowWord[] {
  const c = run.variant.chunks[chunk];
  const { text } = corpus.docs[c.doc];
  const passages = run.question.passages.filter((p) => p.doc === c.doc);
  const asked = new Set(terms(run.question.text));
  const markOf = (w: TextWord): Mark | undefined => {
    if (o.match) return terms(w.text).some((t) => asked.has(t)) ? "match" : undefined;
    const p = passages.find((q) => w.start < q.end && w.end > q.start);
    return p ? (p.kind === "answer" ? "answer" : "outdated") : undefined;
  };
  const words = (spans ?? [c]).flatMap((s) => wordsOf(text, s.start, s.end));
  let lead = 0;
  while (lead < words.length && words[lead].head) lead++;
  let from = lead;
  if (o.skip > 0) {
    const focus = words.findIndex((w, i) => i >= lead && markOf(w) !== undefined);
    if (focus > lead) {
      const at = sentenceStart(words, focus, lead);
      let chars = 0;
      for (let i = lead; i < at; i++) chars += words[i].text.length + 1;
      if (chars > o.skip) from = at;
    }
  }
  const out: FlowWord[] = [];
  if (o.headers) {
    const added = headerLines(corpus.docs[c.doc], corpus.structures[c.doc], c);
    for (const line of added) for (const w of line.split(" ")) out.push({ text: w, start: -1, end: -1, face: "strong", mark: "added" });
  }
  for (let i = 0; i < words.length; i++) {
    if (i >= lead && i < from) continue;
    const w = words[i];
    const opens = i === from && o.stacked && lead > 0;
    if (i === from && from > lead) out.push({ text: "...", start: -1, end: -1, face: "body", mark: "gap", breaks: opens });
    out.push({ text: w.text, start: w.start, end: w.end, face: w.head ? "strong" : "body", mark: markOf(w), breaks: opens && from === lead });
  }
  return out;
}

export function layoutSlip(ink: Ink, words: readonly FlowWord[], width: number, lines: number, size: number): Placed[] {
  const m = ink.measure(size);
  return clipLines(flow(words, width, m), lines, width, m);
}

export interface PlacedStyle {
  readonly size: number;
  readonly lead: number;
  readonly body: string;
  readonly strong: string;
}

export function drawPlaced(ink: Ink, placed: readonly Placed[], x: number, y: number, s: PlacedStyle): void {
  const { p } = ink;
  const base = s.size * 0.82 + (s.lead - s.size) / 2;
  let i = 0;
  while (i < placed.length) {
    const a = placed[i];
    let j = i + 1;
    while (j < placed.length && placed[j].line === a.line && placed[j].mark === a.mark && placed[j].face === a.face) j++;
    const b = placed[j - 1];
    const top = y + a.line * s.lead;
    const w = b.x + b.w - a.x;
    if (a.mark === "answer" || a.mark === "outdated") {
      const color = a.mark === "answer" ? p.lime : p.coral;
      ink.fill({ x: x + a.x - 1.5, y: top + 0.5, w: w + 3, h: s.lead - 1 }, p.rgba(color, 0.17));
      if (a.mark === "answer") ink.fill({ x: x + a.x - 1.5, y: top + s.lead - 1.5, w: w + 3, h: 1.2 }, color);
      else ink.line(x + a.x - 1.5, top + s.lead - 1, x + a.x + w + 1.5, top + s.lead - 1, color, 1.2, [3, 2]);
    }
    if (a.mark === "match") {
      ink.fill({ x: x + a.x - 1.5, y: top + 0.5, w: w + 3, h: s.lead - 1 }, p.rgba(p.accent, 0.2));
      ink.fill({ x: x + a.x - 1.5, y: top + s.lead - 1.8, w: w + 3, h: 1.5 }, p.accent);
    }
    const color = a.mark === "added" ? p.violet : a.mark === "number" ? p.cyan : a.mark === "match" ? p.text : a.mark === "answer" || a.mark === "outdated" ? p.text : a.face === "strong" ? s.strong : s.body;
    ink.faceText(placed.slice(i, j).map((q) => q.text).join(" "), x + a.x, top + base, s.size, a.face, color);
    i = j;
  }
}
