import type { Run } from "./pipeline.ts";
import { assemblePrompt, type Prompt, type PromptSource } from "./prompt.ts";
import { countTokens } from "./tokens.ts";
import type { Corpus, Span } from "./types.ts";

export type FillOutcome = "added" | "merged" | "shared" | "left";

export interface FillStep {
  readonly chunk: number;
  readonly rank: number;
  readonly outcome: FillOutcome;
  readonly tokens: number;
  readonly free: number;
  readonly repeated: number;
  readonly prompt: Prompt;
}

export function sentSpan(run: Run, chunk: number): Span {
  const c = run.variant.chunks[chunk];
  return run.settings.parents && c.parent ? c.parent : { start: c.start, end: c.end };
}

export function partOf(source: Pick<PromptSource, "spans">, span: Span): [number, number] {
  let total = 0;
  let from = 0;
  let to = 0;
  for (const s of source.spans) {
    from += Math.max(0, Math.min(span.start, s.end) - s.start);
    to += Math.max(0, Math.min(span.end, s.end) - s.start);
    total += s.end - s.start;
  }
  return total ? [from / total, to / total] : [0, 1];
}

export function repeatStarts(source: Pick<PromptSource, "spans">, span: Span): boolean {
  return span.start < source.spans[0].start || partOf(source, span)[0] > 0;
}

export function repeatSeam(source: Pick<PromptSource, "spans">, span: Span): number {
  const [from, to] = partOf(source, span);
  return repeatStarts(source, span) ? from : to;
}

export function promptAfter(corpus: Corpus, run: Run, count: number): Prompt {
  return assemblePrompt(corpus.docs, run.variant.chunks, run.top.slice(0, count), run.question, corpus.strings, run.settings);
}

function bodyOf(corpus: Corpus, prompt: Prompt): number {
  let n = 0;
  for (const s of prompt.sources) for (const sp of s.spans) n += countTokens(corpus.docs[s.doc].tokens, sp.start, sp.end);
  return n;
}

export function fillSteps(corpus: Corpus, run: Run): FillStep[] {
  const out: FillStep[] = [];
  let before = promptAfter(corpus, run, 0);
  run.top.forEach((r, i) => {
    const after = i === run.top.length - 1 ? run.prompt : promptAfter(corpus, run, i + 1);
    const c = run.variant.chunks[r.chunk];
    const span = sentSpan(run, r.chunk);
    const own = countTokens(corpus.docs[c.doc].tokens, span.start, span.end);
    const left = after.leftOut.find((x) => x.chunk === r.chunk);
    const grew = bodyOf(corpus, after) - bodyOf(corpus, before);
    const outcome: FillOutcome = left ? "left" : after.sources.length > before.sources.length ? "added" : grew > 0 ? "merged" : "shared";
    out.push({
      chunk: r.chunk,
      rank: r.rank,
      outcome,
      tokens: left ? left.tokens : after.used - before.used,
      free: before.budget - before.used,
      repeated: left ? 0 : own - grew,
      prompt: after,
    });
    before = after;
  });
  return out;
}

export interface Segment {
  readonly kind: "instructions" | "source" | "question";
  readonly n: number;
  readonly from: number;
  readonly tokens: number;
  readonly chunks: readonly number[];
  readonly answer: readonly (readonly [number, number])[];
  readonly outdated: readonly (readonly [number, number])[];
}

export function promptSegments(corpus: Corpus, run: Run, prompt: Prompt = run.prompt): Segment[] {
  const heading = corpus.strings.sources ?? 0;
  const head = prompt.instructions.tokens + heading;
  const out: Segment[] = [{ kind: "instructions", n: 0, from: 0, tokens: head, chunks: [], answer: [], outdated: [] }];
  let at = head;
  for (const s of prompt.sources) {
    const tokens = corpus.docs[s.doc].tokens;
    const body = s.spans.reduce((n, sp) => n + countTokens(tokens, sp.start, sp.end), 0);
    let offset = s.tokens - body;
    const answer: [number, number][] = [];
    const outdated: [number, number][] = [];
    for (const sp of s.spans) {
      for (const p of run.question.passages) {
        if (p.doc !== s.doc) continue;
        const start = Math.max(sp.start, p.start);
        const end = Math.min(sp.end, p.end);
        if (end <= start) continue;
        const a = offset + countTokens(tokens, sp.start, start);
        (p.kind === "answer" ? answer : outdated).push([a, a + countTokens(tokens, start, end)]);
      }
      offset += countTokens(tokens, sp.start, sp.end);
    }
    out.push({ kind: "source", n: s.n, from: at, tokens: s.tokens, chunks: s.chunks, answer, outdated });
    at += s.tokens;
  }
  out.push({ kind: "question", n: 0, from: at, tokens: prompt.used - at, chunks: [], answer: [], outdated: [] });
  return out;
}
