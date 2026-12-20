import { countTokens } from "./tokens.ts";
import type { Ranked } from "./rank.ts";
import type { Chunk, Doc, Span } from "./types.ts";

export const INSTRUCTIONS = {
  plain: "Answer the question using the sources below. Cite the sources you use by their numbers.",
  grounded: "Answer the question using only the sources below. Cite each source you use by its number in square brackets. If the sources don't contain the answer, say that you don't know.",
  dated: "Answer the question using only the sources below. Cite each source you use by its number in square brackets. If the sources don't contain the answer, say that you don't know. If two sources disagree, follow the one updated most recently and say that they disagree.",
} as const;

export type InstructionsId = keyof typeof INSTRUCTIONS;

export const SOURCES_HEADING = "Sources:";
export const QUESTION_LABEL = "Question:";
export const GAP = "...";
export const MAX_SOURCES = 30;

export type Order = "rank" | "document" | "edges";

export interface PromptOptions {
  readonly budget: number;
  readonly order: Order;
  readonly dedupe: boolean;
  readonly merge: boolean;
  readonly parents: boolean;
  readonly instructions: InstructionsId;
  readonly dates: boolean;
}

export interface PromptSource {
  readonly n: number;
  readonly doc: number;
  readonly spans: readonly Span[];
  readonly chunks: readonly number[];
  readonly rank: number;
  readonly tokens: number;
  readonly label: string;
  readonly text: string;
}

export interface LeftOut {
  readonly chunk: number;
  readonly rank: number;
  readonly tokens: number;
}

export interface Prompt {
  readonly instructions: { readonly text: string; readonly tokens: number };
  readonly frame: number;
  readonly sources: readonly PromptSource[];
  readonly question: { readonly text: string; readonly tokens: number };
  readonly leftOut: readonly LeftOut[];
  readonly used: number;
  readonly budget: number;
}

export interface TokenStrings {
  readonly [key: string]: number;
}

export function stringKeys(docCount: number): string[] {
  const keys = [...Object.keys(INSTRUCTIONS).map((id) => `instructions:${id}`), "sources", "question", "gap"];
  for (let n = 1; n <= MAX_SOURCES; n++) keys.push(`number:${n}`);
  for (let d = 0; d < docCount; d++) keys.push(`title:${d}`, `date:${d}`);
  return keys;
}

export function stringText(key: string, docs: readonly Doc[]): string {
  const [kind, arg] = key.split(":");
  if (kind === "instructions") return INSTRUCTIONS[arg as InstructionsId];
  if (kind === "sources") return SOURCES_HEADING;
  if (kind === "question") return QUESTION_LABEL;
  if (kind === "gap") return GAP;
  if (kind === "number") return `[${arg}]`;
  if (kind === "title") return docs[Number(arg)].title;
  if (kind === "date") return dateText(docs[Number(arg)]);
  return "";
}

export function dateText(doc: Doc): string {
  return `(updated ${doc.updated})`;
}

export function labelText(n: number, doc: Doc, dates: boolean): string {
  return dates ? `[${n}] ${doc.title} ${dateText(doc)}` : `[${n}] ${doc.title}`;
}

function need(strings: TokenStrings, key: string): number {
  const v = strings[key];
  if (v === undefined) throw new Error(`No token count for ${key}`);
  return v;
}

function subtract(span: Span, taken: readonly Span[]): Span[] {
  let pieces: Span[] = [span];
  for (const t of taken) {
    const next: Span[] = [];
    for (const p of pieces) {
      if (t.end <= p.start || t.start >= p.end) {
        next.push(p);
        continue;
      }
      if (t.start > p.start) next.push({ start: p.start, end: t.start });
      if (t.end < p.end) next.push({ start: t.end, end: p.end });
    }
    pieces = next;
  }
  return pieces;
}

function blank(text: string, span: Span): boolean {
  return text.slice(span.start, span.end).trim() === "";
}

function union(spans: readonly Span[]): Span[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) out[out.length - 1] = { start: last.start, end: Math.max(last.end, s.end) };
    else out.push({ ...s });
  }
  return out;
}

function joinable(text: string, a: readonly Span[], b: Span): boolean {
  return a.some((s) => (s.start <= b.end && b.start <= s.end) || (s.end <= b.start && blank(text, { start: s.end, end: b.start })) || (b.end <= s.start && blank(text, { start: b.end, end: s.start })));
}

function closeGaps(text: string, spans: readonly Span[]): Span[] {
  const sorted = union(spans);
  const out: Span[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && blank(text, { start: last.end, end: s.start })) out[out.length - 1] = { start: last.start, end: s.end };
    else out.push(s);
  }
  return out;
}

function bodyTokens(doc: Doc, spans: readonly Span[], strings: TokenStrings): number {
  const pieces = spans.filter((s) => !blank(doc.text, s));
  return pieces.reduce((n, s) => n + countTokens(doc.tokens, s.start, s.end), 0) + Math.max(0, pieces.length - 1) * need(strings, "gap");
}

function bodyText(doc: Doc, spans: readonly Span[]): string {
  return spans
    .map((s) => doc.text.slice(s.start, s.end).trim())
    .filter(Boolean)
    .join(`\n${GAP}\n`);
}

interface Draft {
  doc: number;
  spans: Span[];
  chunks: number[];
  rank: number;
  body: number;
}

export function edgesOrder<T>(items: readonly T[]): T[] {
  const front: T[] = [];
  const back: T[] = [];
  items.forEach((x, i) => (i % 2 === 0 ? front.push(x) : back.unshift(x)));
  return [...front, ...back];
}

export function assemblePrompt(
  docs: readonly Doc[],
  chunks: readonly Chunk[],
  ranked: readonly Ranked[],
  question: { readonly text: string; readonly tokens: number },
  strings: TokenStrings,
  options: PromptOptions,
): Prompt {
  const instructions = { text: INSTRUCTIONS[options.instructions], tokens: need(strings, `instructions:${options.instructions}`) };
  const frame = need(strings, "sources") + need(strings, "question");
  let used = instructions.tokens + frame + question.tokens;
  const drafts: Draft[] = [];
  const leftOut: LeftOut[] = [];
  const labelCost = (n: number, doc: number): number => need(strings, `number:${Math.min(n, MAX_SOURCES)}`) + need(strings, `title:${doc}`) + (options.dates ? need(strings, `date:${doc}`) : 0);

  for (const r of ranked) {
    const chunk = chunks[r.chunk];
    const doc = docs[chunk.doc];
    const span: Span = options.parents && chunk.parent ? chunk.parent : { start: chunk.start, end: chunk.end };
    const same = drafts.find((d) => d.doc === chunk.doc && d.spans.some((s) => s.start === span.start && s.end === span.end));
    if (same) {
      same.chunks.push(r.chunk);
      continue;
    }
    const taken = drafts.filter((d) => d.doc === chunk.doc).flatMap((d) => d.spans);
    let pieces = options.dedupe ? subtract(span, taken).filter((p) => !blank(doc.text, p)) : [span];
    if (!pieces.length) {
      const holder = drafts.find((d) => d.doc === chunk.doc && d.spans.some((s) => s.start <= span.start && span.end <= s.end)) ?? drafts.find((d) => d.doc === chunk.doc);
      holder?.chunks.push(r.chunk);
      continue;
    }
    const target = options.merge ? drafts.find((d) => d.doc === chunk.doc && pieces.some((p) => joinable(doc.text, d.spans, p))) : undefined;
    if (target) {
      const spans = closeGaps(doc.text, [...target.spans, ...pieces]);
      const body = bodyTokens(doc, spans, strings);
      const cost = body - target.body;
      if (used + cost <= options.budget) {
        used += cost;
        target.spans = spans;
        target.body = body;
        target.chunks.push(r.chunk);
      } else {
        leftOut.push({ chunk: r.chunk, rank: r.rank, tokens: cost });
      }
      continue;
    }
    pieces = options.dedupe ? pieces : [span];
    const body = bodyTokens(doc, pieces, strings);
    const cost = labelCost(drafts.length + 1, chunk.doc) + body;
    if (used + cost <= options.budget && drafts.length < MAX_SOURCES) {
      used += cost;
      drafts.push({ doc: chunk.doc, spans: pieces, chunks: [r.chunk], rank: r.rank, body });
    } else {
      leftOut.push({ chunk: r.chunk, rank: r.rank, tokens: cost });
    }
  }

  const byRank = [...drafts].sort((a, b) => a.rank - b.rank);
  const ordered =
    options.order === "document"
      ? [...drafts].sort((a, b) => a.doc - b.doc || a.spans[0].start - b.spans[0].start)
      : options.order === "edges"
        ? edgesOrder(byRank)
        : byRank;
  const sources: PromptSource[] = ordered.map((d, i) => {
    const doc = docs[d.doc];
    return {
      n: i + 1,
      doc: d.doc,
      spans: d.spans,
      chunks: d.chunks,
      rank: d.rank,
      tokens: labelCost(i + 1, d.doc) + d.body,
      label: labelText(i + 1, doc, options.dates),
      text: bodyText(doc, d.spans),
    };
  });
  return { instructions, frame, sources, question, leftOut, used, budget: options.budget };
}

export function promptText(p: Prompt): string {
  const parts = [p.instructions.text, "", SOURCES_HEADING, ""];
  for (const s of p.sources) parts.push(s.label, s.text, "");
  parts.push(`${QUESTION_LABEL} ${p.question.text}`);
  return parts.join("\n");
}
