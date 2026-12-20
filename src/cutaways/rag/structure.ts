import type { Block, BlockKind, Section, Structure } from "./types.ts";

interface Line {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

function lines(text: string): Line[] {
  const out: Line[] = [];
  let start = 0;
  while (start < text.length) {
    const nl = text.indexOf("\n", start);
    const end = nl === -1 ? text.length : nl;
    out.push({ start, end, text: text.slice(start, end) });
    start = end + 1;
  }
  return out;
}

function kindOf(line: string): { kind: BlockKind | "blank"; level: number } {
  if (/^\s*$/.test(line)) return { kind: "blank", level: 0 };
  const heading = /^(#{1,6}) /.exec(line);
  if (heading) return { kind: heading[1].length === 1 ? "title" : "heading", level: heading[1].length };
  if (/^(- |\d+\. )/.test(line)) return { kind: "item", level: 0 };
  if (line.startsWith("|")) return { kind: "row", level: 0 };
  return { kind: "paragraph", level: 0 };
}

export function headingText(line: string): string {
  return line.replace(/^#{1,6} /, "").trim();
}

export function parseStructure(text: string): Structure {
  const raw: { kind: BlockKind; level: number; start: number; lineEnd: number }[] = [];
  let tableRows = 0;
  let previous: BlockKind | "blank" = "blank";
  for (const line of lines(text)) {
    const { kind, level } = kindOf(line.text);
    if (kind === "blank") {
      previous = "blank";
      tableRows = 0;
      continue;
    }
    if (kind === "row") {
      tableRows++;
      if (tableRows === 2) {
        raw[raw.length - 1] = { ...raw[raw.length - 1], kind: "table", lineEnd: line.end };
        previous = kind;
        continue;
      }
    } else {
      tableRows = 0;
    }
    if (kind === "paragraph" && previous === "paragraph") {
      raw[raw.length - 1] = { ...raw[raw.length - 1], lineEnd: line.end };
      continue;
    }
    raw.push({ kind, level, start: line.start, lineEnd: line.end });
    previous = kind;
  }

  const sections: Section[] = [];
  const blocks: Block[] = [];
  const stack: string[] = [];
  raw.forEach((b, i) => {
    const start = i === 0 ? 0 : b.start;
    const end = i + 1 < raw.length ? raw[i + 1].start : text.length;
    if (b.kind === "title" || b.kind === "heading") {
      const name = headingText(text.slice(b.start, b.lineEnd));
      stack.length = Math.max(0, b.level - 1);
      while (stack.length < b.level - 1) stack.push("");
      stack.push(name);
      if (sections.length) sections[sections.length - 1] = { ...sections[sections.length - 1], end: start };
      sections.push({ start, end: text.length, path: stack.filter(Boolean), heading: { start: b.start, end: b.lineEnd } });
    } else if (!sections.length) {
      sections.push({ start: 0, end: text.length, path: [], heading: null });
    }
    blocks.push({ kind: b.kind, level: b.level, start, end, section: sections.length - 1 });
  });
  if (!sections.length) sections.push({ start: 0, end: text.length, path: [], heading: null });
  return { blocks, sections };
}

export function sectionAt(structure: Structure, char: number): number {
  const s = structure.sections;
  for (let i = s.length - 1; i >= 0; i--) if (s[i].start <= char) return i;
  return 0;
}
