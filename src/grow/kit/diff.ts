export type LineKind = "add" | "del" | "same" | "move" | "fold";

export interface DiffLine {
  readonly kind: LineKind;
  readonly text: string;
  readonly folded?: number;
}

const CONTEXT = 2;
const MIN_FOLD = 2;

const split = (code: string): string[] => code.trimEnd().split("\n");

function table(a: readonly string[], b: readonly string[]): number[][] {
  const t = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      t[i]![j] = a[i] === b[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
    }
  }
  return t;
}

function walk(a: readonly string[], b: readonly string[]): DiffLine[] {
  const t = table(a, b);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ kind: "same", text: b[j]! });
      i += 1;
      j += 1;
    } else if (i < a.length && (j >= b.length || t[i + 1]![j]! >= t[i]![j + 1]!)) {
      out.push({ kind: "del", text: a[i]! });
      i += 1;
    } else {
      out.push({ kind: "add", text: b[j]! });
      j += 1;
    }
  }
  return out;
}

function fold(lines: readonly DiffLine[]): DiffLine[] {
  const near = lines.map((_, index) =>
    lines.slice(Math.max(0, index - CONTEXT), index + CONTEXT + 1).some((l) => l.kind !== "same"),
  );
  const out: DiffLine[] = [];
  let hidden: DiffLine[] = [];
  const flush = () => {
    if (hidden.length > MIN_FOLD) out.push({ kind: "fold", text: "", folded: hidden.length });
    else out.push(...hidden);
    hidden = [];
  };
  lines.forEach((line, index) => {
    if (line.kind !== "same" || near[index]) {
      flush();
      out.push(line);
    } else {
      hidden.push(line);
    }
  });
  flush();
  return out;
}

export function lineDiff(before: string, after: string): DiffLine[] {
  return fold(walk(split(before), split(after)));
}

export function whole(code: string, kind: "add" | "move" | "same"): DiffLine[] {
  return split(code).map((text) => ({ kind, text }));
}

export function lineCount(code: string): number {
  return split(code).length;
}
