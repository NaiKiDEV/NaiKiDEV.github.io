export type LineKind = "title" | "heading" | "text" | "item" | "row" | "rule";

export interface VisualLine {
  readonly start: number;
  readonly end: number;
  readonly y: number;
  readonly kind: LineKind;
  readonly indent: number;
  readonly scale: number;
  readonly cells: readonly number[];
}

export interface PageLayout {
  readonly cols: number;
  readonly lines: readonly VisualLine[];
  readonly height: number;
}

function wrap(text: string, from: number, to: number, cols: number): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let start = from;
  while (start < to) {
    if (to - start <= cols) {
      out.push({ start, end: to });
      break;
    }
    let cut = text.lastIndexOf(" ", start + cols);
    if (cut <= start) cut = start + cols;
    out.push({ start, end: cut });
    start = cut;
    while (start < to && text[start] === " ") start++;
  }
  return out;
}

export function layoutPage(text: string, cols: number): PageLayout {
  const lines: VisualLine[] = [];
  let y = 0;
  let pos = 0;
  let first = true;
  while (pos <= text.length) {
    const nl = text.indexOf("\n", pos);
    const end = nl === -1 ? text.length : nl;
    const raw = text.slice(pos, end);
    if (raw.trim() === "") {
      if (!first) y += 0.6;
    } else if (/^#{1,6} /.test(raw)) {
      const title = raw.startsWith("# ");
      if (!first) y += 0.3;
      for (const w of wrap(text, pos, end, cols)) {
        lines.push({ start: w.start, end: w.end, y, kind: title ? "title" : "heading", indent: 0, scale: 1, cells: [] });
        y += 1;
      }
    } else if (raw.startsWith("|")) {
      const rule = /^\|[-| ]+\|?$/.test(raw);
      const scale = Math.min(1, cols / raw.length);
      const cells: number[] = [];
      for (let i = 1; i < raw.length - 1; i++) if (raw[i] === "|") cells.push(i * scale);
      lines.push({ start: pos, end, y, kind: rule ? "rule" : "row", indent: 0, scale, cells });
      y += rule ? 0.5 : 1;
    } else {
      const item = /^(- |\d+\. )/.exec(raw);
      const indent = item ? 2 : 0;
      wrap(text, pos, end, cols - indent).forEach((w, i) => {
        lines.push({ start: w.start, end: w.end, y, kind: item ? "item" : "text", indent: i === 0 ? 0 : indent, scale: 1, cells: [] });
        y += 1;
      });
    }
    first = false;
    if (nl === -1) break;
    pos = nl + 1;
  }
  return { cols, lines, height: y };
}
