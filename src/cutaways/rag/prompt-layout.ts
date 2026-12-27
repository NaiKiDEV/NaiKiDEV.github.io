import { clipLines, flow, type FlowWord, type Measure, type Placed } from "./flow.ts";
import type { Rect } from "./ink.ts";
import type { Run } from "./pipeline.ts";
import { GAP, QUESTION_LABEL, SOURCES_HEADING, dateText, type Prompt } from "./prompt.ts";
import { slipWords } from "./slip-text.ts";
import { promptSegments, type Segment } from "./steps.ts";
import type { Corpus } from "./types.ts";

export interface PromptFrame {
  readonly page: Rect;
  readonly side: Rect;
  readonly ruler: number;
}

export function promptFrame(width: number, height: number, compact: boolean): PromptFrame {
  const ruler = compact ? 38 : 44;
  const side = compact ? 40 : Math.round(Math.max(168, Math.min(210, width * 0.24)));
  const gap = compact ? 20 : 46;
  const top = 22;
  return {
    ruler,
    page: { x: ruler, y: top, w: width - ruler - gap - side, h: height - top - 3 },
    side: { x: width - side, y: top, w: side, h: height - top - 3 },
  };
}

export interface Block {
  readonly id: string;
  readonly segment: Segment;
  readonly rect: Rect;
}

function blockId(s: Segment): string {
  return s.kind === "source" ? `source:${s.chunks[0]}` : s.kind;
}

export function promptBlocks(corpus: Corpus, run: Run, prompt: Prompt, page: Rect): Block[] {
  const scale = page.h / prompt.budget;
  return promptSegments(corpus, run, prompt).map((segment) => ({
    id: blockId(segment),
    segment,
    rect: { x: page.x, y: page.y + segment.from * scale, w: page.w, h: segment.tokens * scale },
  }));
}

export function rulerStep(budget: number): number {
  return budget <= 400 ? 50 : budget <= 800 ? 100 : 200;
}

export function rowRect(side: Rect, count: number, i: number): Rect {
  const h = Math.min(side.w < 100 ? 74 : 200, side.h / Math.max(count, 1));
  return { x: side.x, y: side.y + i * h + 3, w: side.w, h: h - 6 };
}

const SMALL_TEXT = 11.5;
const SMALLEST = 11;

const plain = (text: string, face: "body" | "strong"): FlowWord[] => text.split(" ").map((t) => ({ text: t, start: -1, end: -1, face }));

function blockWords(corpus: Corpus, run: Run, prompt: Prompt, s: Segment, stacked: boolean): FlowWord[] {
  if (s.kind === "instructions") {
    const heading = plain(SOURCES_HEADING, "strong");
    return [...plain(prompt.instructions.text, "body"), ...heading.map((w, i) => ({ ...w, breaks: stacked && i === 0 }))];
  }
  if (s.kind === "question") return [...plain(QUESTION_LABEL, "strong"), ...plain(prompt.question.text, "body")];
  const source = prompt.sources[s.n - 1];
  const doc = corpus.docs[source.doc];
  const label = [...plain(`[${s.n}] ${doc.title}`, "strong").map((w) => ({ ...w, mark: "number" as const })), ...(run.settings.dates ? plain(dateText(doc), "strong").map((w) => ({ ...w, mark: "added" as const })) : [])];
  const body = source.spans.flatMap((span, i): FlowWord[] => {
    const words = slipWords(corpus, run, s.chunks[0], { match: false, skip: 0, headers: false, stacked: false }, [span]);
    return i ? [{ text: GAP, start: -1, end: -1, face: "body", mark: "gap" }, ...words] : words;
  });
  return [...label, ...body.map((w, i) => (i === 0 && stacked ? { ...w, breaks: true } : w))];
}

export function leadOf(size: number): number {
  return Math.round(size * (size > SMALL_TEXT ? 1.25 : 1.18));
}

export interface BlockText {
  readonly words: Placed[];
  readonly full: boolean;
}

export function layoutBlock(corpus: Corpus, run: Run, prompt: Prompt, s: Segment, width: number, height: number, lead: number, measure: Measure): BlockText {
  const lines = Math.max(1, Math.floor((height - 4) / lead));
  for (const stacked of [true, false]) {
    const placed = flow(blockWords(corpus, run, prompt, s, stacked), width, measure);
    const need = placed[placed.length - 1].line + 1;
    if (need <= lines) return { words: placed, full: true };
  }
  return { words: clipLines(flow(blockWords(corpus, run, prompt, s, lines > 3), width, measure), lines, width, measure), full: false };
}

export function fitPrompt(corpus: Corpus, run: Run, page: Rect, width: number, largest: number, measureAt: (size: number) => Measure): number {
  const blocks = promptBlocks(corpus, run, run.prompt, page);
  for (let size = largest; size > SMALLEST; size -= 0.5) if (blocks.every((b) => layoutBlock(corpus, run, run.prompt, b.segment, width, b.rect.h, leadOf(size), measureAt(size)).full)) return size;
  return SMALLEST;
}
