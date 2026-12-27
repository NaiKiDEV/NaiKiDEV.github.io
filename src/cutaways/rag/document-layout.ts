import { headerLines } from "./chunk.ts";
import type { Measure } from "./flow.ts";
import type { Rect } from "./ink.ts";
import { placeSlips, type Cut } from "./slips.ts";
import { typeset, wordAt, type Sheet } from "./typeset.ts";
import type { Corpus, Span, Variant } from "./types.ts";

export interface DocumentFrame {
  readonly strip: { readonly y: number; readonly h: number };
  readonly page: Rect;
  readonly pad: number;
  readonly labels: number;
  readonly side: Rect | null;
}

export function documentFrame(width: number, height: number, compact: boolean): DocumentFrame {
  if (compact) return { strip: { y: 0, h: 0 }, page: { x: 8, y: 10, w: width - 16 - 30, h: height - 20 }, pad: 8, labels: width - 30, side: null };
  const side = Math.round(Math.max(146, Math.min(200, width * 0.215)));
  const pad = 10;
  const labelRoom = 90;
  const top = 74;
  return {
    strip: { y: 2, h: 42 },
    page: { x: pad, y: top, w: width - side - labelRoom - pad * 2, h: height - top - 8 },
    pad,
    labels: width - side - labelRoom + 8,
    side: { x: width - side, y: top - pad + 2, w: side, h: height - top + pad - 3 },
  };
}

export function docCuts(corpus: Corpus, variant: Variant, doc: number, sheet: Sheet): { cuts: Cut[]; chunks: number[] } {
  const cuts: Cut[] = [];
  const chunks: number[] = [];
  let parent = -1;
  variant.chunks.forEach((c, i) => {
    if (c.doc !== doc) return;
    const added = variant.spec.headers && headerLines(corpus.docs[doc], corpus.structures[doc], c).length > 0 ? 1.1 : 0;
    const joined = c.parent !== null && c.parent.start === parent;
    parent = c.parent?.start ?? -1;
    cuts.push({ from: wordAt(sheet, c.start), to: wordAt(sheet, c.end), open: c.parent === null ? 1 : joined ? 0.7 : 2, added });
    chunks.push(i);
  });
  return { cuts, chunks };
}

export interface FittedSheet {
  readonly sheet: Sheet;
  readonly size: number;
  readonly small: number;
}

export const SMALLEST = 11;
export const PAD = 3.5;
export const GAP = 5;
const ROOMY = 18;
const READABLE = 12.5;
const LARGEST = 14;
const SMALL = 0.46;
const SMALLER = 0.32;

function sectionsByNeed(corpus: Corpus, doc: number, passages: readonly Span[]): number[] {
  const { sections } = corpus.structures[doc];
  const wanted = sections.flatMap((s, i) => (passages.some((p) => p.start < s.end && p.end > s.start) ? [i] : []));
  const near = wanted.length ? wanted : [0];
  const away = (i: number): number => Math.min(...near.map((n) => Math.abs(n - i)));
  return sections.map((_, i) => i).filter((i) => away(i) > 0).sort((a, b) => away(b) - away(a) || b - a);
}

export interface FitOptions {
  readonly passages: readonly Span[];
  readonly fixed?: number;
}

export function heightOf(corpus: Corpus, variant: Variant, doc: number, sheet: Sheet, gap = GAP): number {
  return placeSlips(sheet, docCuts(corpus, variant, doc, sheet).cuts, { gap, pad: PAD }).height;
}

export function fitSheets(corpus: Corpus, doc: number, width: number, height: number, measureAt: (size: number) => Measure, { passages, fixed }: FitOptions): FittedSheet[] {
  const { text } = corpus.docs[doc];
  const { sections } = corpus.structures[doc];
  const order = sectionsByNeed(corpus, doc, passages);
  const made = new Map<string, FittedSheet>();
  const make = (size: number, small: number, scale = SMALL): FittedSheet => {
    const key = `${size}:${small}:${scale}`;
    let fitted = made.get(key);
    if (!fitted) {
      const spans = order.slice(0, small).map((i) => sections[i]);
      const sheet = typeset(text, width, size * (fixed ? 1.36 : size > SMALLEST ? 1.3 : 1.18), measureAt(size), (at) => (spans.some((s) => s.start <= at && at < s.end) ? scale : 1));
      fitted = { sheet, size, small };
      made.set(key, fitted);
    }
    return fitted;
  };
  if (fixed !== undefined) return corpus.variants.map(() => make(fixed, 0));
  const fits = (v: Variant, f: FittedSheet): boolean => heightOf(corpus, v, doc, f.sheet) <= height;
  let steps = 0;
  let most = (LARGEST - SMALLEST) * 2;
  while (steps < most) {
    const mid = (steps + most) >> 1;
    const at = LARGEST - mid / 2;
    if (corpus.variants.every((v) => fits(v, make(at, at > READABLE ? 0 : order.length)))) most = mid;
    else steps = mid + 1;
  }
  const size = LARGEST - steps / 2;
  return corpus.variants.map((v) => {
    let lo = 0;
    let hi = order.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (fits(v, make(size, mid))) hi = mid;
      else lo = mid + 1;
    }
    const best = make(size, lo);
    return fits(v, best) ? best : make(size, lo, SMALLER);
  });
}

export function gapFor(corpus: Corpus, variant: Variant, doc: number, sheet: Sheet, height: number): number {
  const spare = height - heightOf(corpus, variant, doc, sheet);
  const more = heightOf(corpus, variant, doc, sheet, GAP + 1) - heightOf(corpus, variant, doc, sheet);
  return spare > 0 && more > 0 ? Math.min(ROOMY, GAP + spare / more) : GAP;
}
