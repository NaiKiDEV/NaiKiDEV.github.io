import type { Tone } from "./tones.ts";
import type { Part, Read, Span } from "./trace.ts";
import { goPrint, isMap, parseFirst, toValue, type V } from "./yaml.ts";

export interface Piece {
  readonly from: number;
  readonly to: number;
  readonly path: string;
  readonly helper: string;
  readonly tone: Tone;
}

export interface Raw {
  text: string;
  line: number;
  span: number;
  helper: string;
  helperLine: number;
  pieces: Piece[];
  own: number;
  pad: number;
}

const NO_VALUE = "<no value>";

function printed(v: V | undefined): string {
  return v === undefined || v === null || typeof v === "object" && (isMap(v) || Array.isArray(v)) ? "" : goPrint(v);
}

function placed(text: string, reads: readonly Read[], tone: (path: string) => Tone, helper: string): Piece[] {
  const out: Piece[] = [];
  for (const r of reads) {
    const value = printed(r.value);
    if (!value) continue;
    let at = text.indexOf(value);
    while (at >= 0 && out.some((p) => at < p.to && at + value.length > p.from)) at = text.indexOf(value, at + 1);
    if (at >= 0) out.push({ from: at, to: at + value.length, path: r.path, helper, tone: tone(r.path) });
  }
  if (out.length === 0 && reads.length) {
    const r = reads.find((x) => !x.missing) ?? (reads[0] as Read);
    const lead = text.length - text.trimStart().length;
    out.push({ from: lead, to: text.length, path: r.path, helper, tone: tone(r.path) });
  }
  return out.sort((a, b) => a.from - b.from);
}

function yamlPaths(text: string, base: string): string[] {
  const found = new Map<string, number>();
  try {
    toValue(parseFirst(text), new Map(), "", found);
  } catch {
    found.clear();
  }
  const at: string[] = [];
  for (const [p, line] of found) at[line - 1] = p.startsWith("[") ? `${base}${p}` : `${base}.${p}`;
  let last = base;
  return text.split("\n").map((_, i) => (last = at[i] ?? last));
}

interface Inner {
  pieces: Piece[];
  helper: string;
  helperLine: number;
}

function innerLines(text: string, span: Span, tone: (path: string) => Tone): Inner[] {
  const lines = text.split("\n");
  const part: Part | undefined = span.parts[span.parts.length - 1];
  const source = part?.text.split("\n") ?? [];
  const skip = part ? [0, 1].find((d) => lines.length === source.length + d && source.every((s, i) => (lines[i + d] as string).endsWith(s))) : undefined;
  if (!part || skip === undefined) return lines.map((l) => ({ pieces: l.trim() ? placed(l, span.reads, tone, "") : [], helper: "", helperLine: 0 }));
  const shift = (i: number): number => (lines[i + skip] as string).length - (source[i] as string).length;
  const empty: Inner = { pieces: [], helper: "", helperLine: 0 };
  if (part.kind === "yaml") {
    const paths = yamlPaths(part.text, part.name);
    const made = source.map((s, i): Inner => {
      const path = paths[i] as string;
      const lead = s.length - s.trimStart().length;
      return { pieces: [{ from: shift(i) + lead, to: shift(i) + s.length, path, helper: "", tone: tone(path) }], helper: "", helperLine: 0 };
    });
    return skip ? [empty, ...made] : made;
  }
  const made = breakLines(part.text, part.spans, part.source, tone).map((raw, i): Inner => {
    const lead = raw.text.length - raw.text.trimStart().length;
    const pieces: Piece[] = [];
    let at = lead;
    const plain = (to: number): void => {
      if (to > at) pieces.push({ from: at + shift(i), to: to + shift(i), path: "", helper: part.name, tone: "helper" });
    };
    for (const p of raw.pieces) {
      plain(p.from);
      pieces.push({ ...p, from: p.from + shift(i), to: p.to + shift(i), helper: p.helper || part.name });
      at = Math.max(at, p.to);
    }
    plain(raw.text.length);
    return { pieces, helper: raw.helper || part.name, helperLine: raw.helperLine || raw.line };
  });
  return skip ? [empty, ...made] : made;
}

export function atOrBefore(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((sorted[mid] as number) <= value) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

export function breakLines(text: string, spans: readonly Span[], source: string, tone: (path: string) => Tone): Raw[] {
  const inner = new Map<Span, { lines: Inner[]; next: number }>();
  const starts = lineStarts(source);
  const out: Raw[] = [];
  let start = 0;
  let first = 0;
  for (const line of text.split("\n")) {
    const end = start + line.length;
    const lead = start + (line.length - line.trimStart().length);
    const raw: Raw = { text: line, line: 0, span: -1, helper: "", helperLine: 0, pieces: [], own: 0, pad: 0 };
    while (first < spans.length && (spans[first] as Span).to < start) first++;
    for (let i = first; i < spans.length; i++) {
      const s = spans[i] as Span;
      if (s.from > end) break;
      const owns = lead < end ? s.from <= lead && lead < s.to : s.from <= start && (s.to > start || i === spans.length - 1 || (spans[i + 1] as Span).from > start);
      const blanks = Math.max(0, Math.min(s.to, lead) - Math.max(s.from, start));
      if (s.kind === "text") raw.own += blanks;
      if (owns || (raw.span < 0 && s.to >= end)) {
        raw.span = i;
        raw.line = atOrBefore(starts, s.kind === "text" ? s.pos + Math.max(0, (lead < end ? lead : start) - s.from) : s.pos) + 1;
      }
      if (s.kind !== "action" || (s.from === s.to && s.from === end && s.from !== start && line.trim() === "")) continue;
      const known = inner.get(s) ?? { lines: innerLines(text.slice(s.from, s.to), s, tone), next: 0 };
      inner.set(s, known);
      const n = known.next++;
      const info = known.lines[n];
      if (!info) continue;
      const offset = n === 0 ? s.from - start : 0;
      for (const p of info.pieces) raw.pieces.push({ ...p, from: p.from + offset, to: p.to + offset });
      if (owns && blanks) raw.pad = Math.min(s.pad, blanks);
      if (owns && info.helper) {
        raw.helper = info.helper;
        raw.helperLine = info.helperLine;
      }
    }
    out.push(raw);
    start = end + 1;
  }
  return out;
}

export function withoutNoValue(raw: Raw): Raw {
  if (!raw.text.includes(NO_VALUE)) return raw;
  let { text, pieces } = raw;
  for (let at = text.indexOf(NO_VALUE); at >= 0; at = text.indexOf(NO_VALUE)) {
    const move = (x: number): number => (x <= at ? x : Math.max(at, x - NO_VALUE.length));
    text = text.slice(0, at) + text.slice(at + NO_VALUE.length);
    pieces = pieces.map((p) => ({ ...p, from: move(p.from), to: move(p.to) }));
  }
  return { ...raw, text, pieces };
}
