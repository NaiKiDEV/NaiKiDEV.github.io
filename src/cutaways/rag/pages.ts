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

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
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

function lineAt(layout: PageLayout, char: number): number {
  const ls = layout.lines;
  let lo = 0;
  let hi = ls.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ls[mid].start <= char) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function colOf(line: VisualLine, char: number): number {
  const c = Math.max(line.start, Math.min(char, line.end));
  return line.indent + (c - line.start) * line.scale;
}

export function spanRects(layout: PageLayout, start: number, end: number): Rect[] {
  if (end <= start || !layout.lines.length) return [];
  const a = lineAt(layout, start);
  let b = lineAt(layout, Math.max(start, end - 1));
  while (b > a && layout.lines[b].start >= end) b--;
  const la = layout.lines[a];
  const lb = layout.lines[b];
  const cols = layout.cols;
  const x0 = start <= la.start ? 0 : colOf(la, start);
  const x1 = end >= lb.end ? cols : colOf(lb, end);
  if (a === b) return [{ x: x0, y: la.y, w: Math.max(0.5, x1 - x0), h: 1 }];
  const out: Rect[] = [{ x: x0, y: la.y, w: cols - x0, h: 1 }];
  const top = la.y + 1;
  if (lb.y > top) out.push({ x: 0, y: top, w: cols, h: lb.y - top });
  out.push({ x: 0, y: lb.y, w: x1, h: 1 });
  return out;
}

export function lineSegments(layout: PageLayout, start: number, end: number): Rect[] {
  const out: Rect[] = [];
  for (const l of layout.lines) {
    if (l.end <= start || l.start >= end || l.kind === "rule") continue;
    const x0 = colOf(l, Math.max(start, l.start));
    const x1 = colOf(l, Math.min(end, l.end));
    if (x1 > x0) out.push({ x: x0, y: l.y, w: x1 - x0, h: 1 });
  }
  return out;
}

export function charAtPoint(layout: PageLayout, col: number, y: number): number | null {
  if (!layout.lines.length) return null;
  let best = layout.lines[0];
  for (const l of layout.lines) {
    if (l.y <= y) best = l;
    else break;
  }
  const c = Math.round(best.start + Math.max(0, col - best.indent) / best.scale);
  return Math.max(best.start, Math.min(c, best.end));
}
