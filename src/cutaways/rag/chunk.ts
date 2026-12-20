import { sectionAt } from "./structure.ts";
import { charAt, countTokens, lowerBound } from "./tokens.ts";
import type { Block, Chunk, ChunkingSpec, Doc, Span, Structure, TokenMap } from "./types.ts";

function snapBack(tokens: TokenMap, at: number, floor: number): number {
  let i = at;
  while (i > floor && tokens.cont[i]) i--;
  return i > floor ? i : at;
}

export function fixedSpans(tokens: TokenMap, size: number, overlap: number): Span[] {
  const total = tokens.starts.length;
  const out: Span[] = [];
  if (total === 0) return [{ start: 0, end: tokens.length }];
  let s = 0;
  for (;;) {
    const start = out.length === 0 ? 0 : charAt(tokens, s);
    if (s + size >= total) {
      out.push({ start, end: tokens.length });
      return out;
    }
    const e = snapBack(tokens, s + size, s);
    out.push({ start, end: charAt(tokens, e) });
    let next = e - overlap;
    while (next < e && tokens.cont[next]) next++;
    s = next > s ? next : e;
  }
}

function sentenceCuts(text: string, span: Span): number[] {
  const cuts: number[] = [];
  const re = /[.!?;:](?=\s)\s+|\n+/g;
  re.lastIndex = span.start;
  for (;;) {
    const m = re.exec(text);
    if (!m || m.index >= span.end) break;
    const at = m.index + m[0].length;
    if (at < span.end) cuts.push(at);
  }
  return cuts;
}

function units(blocks: readonly Block[]): Span[] {
  const out: Span[] = [];
  let pending: number | null = null;
  for (const b of blocks) {
    const glue = b.kind === "title" || b.kind === "heading" || b.kind === "table";
    const start: number = pending ?? b.start;
    if (glue) {
      pending = start;
      continue;
    }
    out.push({ start, end: b.end });
    pending = null;
  }
  if (pending !== null) {
    const last = blocks[blocks.length - 1];
    if (out.length) out[out.length - 1] = { start: out[out.length - 1].start, end: last.end };
    else out.push({ start: pending, end: last.end });
  }
  return out;
}

function pack(pieces: readonly Span[], tokens: TokenMap, max: number): Span[] {
  const out: Span[] = [];
  let cur: Span | null = null;
  for (const p of pieces) {
    if (cur && countTokens(tokens, cur.start, p.end) <= max) {
      cur = { start: cur.start, end: p.end };
      continue;
    }
    if (cur) out.push(cur);
    cur = p;
  }
  if (cur) out.push(cur);
  return out;
}

function splitLarge(text: string, tokens: TokenMap, span: Span, max: number): Span[] {
  if (countTokens(tokens, span.start, span.end) <= max) return [span];
  const cuts = sentenceCuts(text, span);
  const bounds = [span.start, ...cuts, span.end];
  const sentences: Span[] = [];
  for (let i = 0; i + 1 < bounds.length; i++) sentences.push({ start: bounds[i], end: bounds[i + 1] });
  const out: Span[] = [];
  for (const s of sentences) {
    if (countTokens(tokens, s.start, s.end) <= max) {
      out.push(s);
      continue;
    }
    const first = lowerBound(tokens, s.start);
    const sub = fixedSpans({ starts: tokens.starts.slice(first, lowerBound(tokens, s.end)).map((x) => x - s.start), cont: tokens.cont.slice(first, lowerBound(tokens, s.end)), length: s.end - s.start }, max, 0);
    for (const x of sub) out.push({ start: x.start + s.start, end: x.end + s.start });
  }
  return pack(out, tokens, max);
}

export function sectionGroups(structure: Structure): { span: Span; blocks: Block[] }[] {
  const groups: { span: Span; blocks: Block[] }[] = [];
  let carry: Block[] = [];
  structure.sections.forEach((_, i) => {
    const blocks = [...carry, ...structure.blocks.filter((b) => b.section === i)];
    const onlyHeadings = blocks.every((b) => b.kind === "title" || b.kind === "heading");
    if (onlyHeadings && i + 1 < structure.sections.length) {
      carry = blocks;
      return;
    }
    carry = [];
    if (blocks.length) groups.push({ span: { start: blocks[0].start, end: blocks[blocks.length - 1].end }, blocks });
  });
  return groups;
}

export function sectionSpans(text: string, tokens: TokenMap, structure: Structure, max: number): { span: Span; parent: Span }[] {
  const out: { span: Span; parent: Span }[] = [];
  for (const group of sectionGroups(structure)) {
    const parent = group.span;
    if (countTokens(tokens, parent.start, parent.end) <= max) {
      out.push({ span: parent, parent });
      continue;
    }
    const pieces = units(group.blocks).flatMap((u) => splitLarge(text, tokens, u, max));
    for (const span of pack(pieces, tokens, max)) out.push({ span, parent });
  }
  return out;
}

export function chunkDoc(doc: Doc, docIndex: number, structure: Structure, spec: ChunkingSpec): Chunk[] {
  if (spec.kind === "fixed") {
    return fixedSpans(doc.tokens, spec.size, spec.overlap).map((s, n) => ({
      doc: docIndex,
      n,
      start: s.start,
      end: s.end,
      section: sectionAt(structure, s.start),
      parent: null,
    }));
  }
  return sectionSpans(doc.text, doc.tokens, structure, spec.size).map((s, n) => ({
    doc: docIndex,
    n,
    start: s.span.start,
    end: s.span.end,
    section: sectionAt(structure, s.span.start),
    parent: spec.parents ? s.parent : null,
  }));
}

export function chunkCorpus(docs: readonly Doc[], structures: readonly Structure[], spec: ChunkingSpec): Chunk[] {
  return docs.flatMap((d, i) => chunkDoc(d, i, structures[i], spec));
}

export function headerLines(doc: Doc, structure: Structure, chunk: Span): string[] {
  const section = structure.sections[sectionAt(structure, chunk.start)];
  const path = [...section.path];
  const own = section.heading && section.heading.start >= chunk.start && section.heading.start < chunk.end && doc.text.slice(chunk.start, section.heading.start).trim() === "";
  if (own) path.pop();
  return path;
}

export function chunkText(doc: Doc, chunk: Span): string {
  return doc.text.slice(chunk.start, chunk.end).trim();
}

export function embedText(doc: Doc, structure: Structure, chunk: Span, headers: boolean): string {
  const body = chunkText(doc, chunk);
  if (!headers) return body;
  const head = headerLines(doc, structure, chunk);
  return head.length ? `${head.join("\n")}\n\n${body}` : body;
}
