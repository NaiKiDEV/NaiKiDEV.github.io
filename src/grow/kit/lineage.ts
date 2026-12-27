export type LineKind = "same" | "moved" | "new";

export interface CodeLine {
  readonly kind: LineKind;
  readonly from: number | null;
  readonly shape: string;
}

export interface CodeFile {
  readonly name: string;
  readonly start: number;
  readonly lines: readonly CodeLine[];
}

export interface Import {
  readonly from: string;
  readonly line: number;
  readonly to: string;
}

export interface Structure {
  readonly files: readonly CodeFile[];
  readonly imports: readonly Import[];
}

type Files = ReadonlyMap<string, string>;

interface Loose {
  readonly file: string;
  readonly index: number;
  readonly tokens: readonly string[];
}

const ALIKE = 0.66;
const MIN_TOKENS = 2;
const MAX_WORD = 35;

export const linesOf = (code: string): readonly string[] => code.trimEnd().split("\n");

export function shapeOf(line: string): string {
  const indent = line.length - line.trimStart().length;
  const words = line.trim().split(/\s+/).filter(Boolean);
  return Math.min(indent, MAX_WORD).toString(36) + words.map((w) => Math.min(w.length, MAX_WORD).toString(36)).join("");
}

export function pairs<T>(a: readonly T[], b: readonly T[]): readonly (readonly [number, number])[] {
  const t = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      t[i]![j] = a[i] === b[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
    }
  }
  const out: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push([i, j]);
      i += 1;
      j += 1;
    } else if (t[i + 1]![j]! >= t[i]![j + 1]!) i += 1;
    else j += 1;
  }
  return out;
}

const tokensOf = (line: string): readonly string[] => line.trim().match(/[\w$]+|[^\s\w$]/g) ?? [];
const KEYWORDS = new Set(["async", "await", "const", "export", "from", "function", "import", "return", "type", "void"]);
const namesOf = (tokens: readonly string[]): readonly string[] => tokens.filter((t) => /[A-Za-z]/.test(t) && !KEYWORDS.has(t));

export function alike(a: readonly string[], b: readonly string[]): number {
  if (a.length < MIN_TOKENS || b.length < MIN_TOKENS) return 0;
  const names = namesOf(a);
  const others = namesOf(b);
  if (names.length === 0 || others.length === 0) return a.join(" ") === b.join(" ") ? 1 : 0;
  if (!names.some((n) => others.includes(n))) return 0;
  return (2 * pairs(a, b).length) / (a.length + b.length);
}

function importsOf(files: Files): readonly Import[] {
  return [...files].flatMap(([name, code]) =>
    linesOf(code).flatMap((line, index) => {
      const target = /^import .* from "\.\/([\w-]+)";$/.exec(line)?.[1];
      const to = target && [...files.keys()].find((other) => other.replace(/\.tsx?$/, "") === target);
      return to ? [{ from: name, line: index, to }] : [];
    }),
  );
}

function matchLoose(gone: readonly Loose[], came: readonly Loose[]): ReadonlyMap<Loose, Loose> {
  const all = came
    .flatMap((to) => gone.map((from) => ({ to, from, score: alike(from.tokens, to.tokens) })))
    .filter(({ score }) => score >= ALIKE)
    .sort((a, b) => b.score - a.score || a.to.index - b.to.index || a.from.index - b.from.index);
  const used = new Set<Loose>();
  const out = new Map<Loose, Loose>();
  for (const { to, from } of all) {
    if (out.has(to) || used.has(from)) continue;
    used.add(from);
    out.set(to, from);
  }
  return out;
}

function starts(files: Files): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  let next = 0;
  for (const [name, code] of files) {
    out.set(name, next);
    next += linesOf(code).length;
  }
  return out;
}

export function structureOf(now: Files, before: Files | undefined): Structure {
  const nowStart = starts(now);
  const wasStart = starts(before ?? new Map());
  const kept = new Map<string, ReadonlyMap<number, number>>();
  const gone: Loose[] = [];
  const came: Loose[] = [];
  for (const name of new Set([...now.keys(), ...(before?.keys() ?? [])])) {
    const was = before?.has(name) ? linesOf(before.get(name) ?? "") : [];
    const is = now.has(name) ? linesOf(now.get(name) ?? "") : [];
    const same = pairs(was, is);
    kept.set(name, new Map(same.map(([i, j]) => [j, i])));
    const stayed = new Set(same.map(([i]) => i));
    was.forEach((line, index) => {
      if (!stayed.has(index)) gone.push({ file: name, index, tokens: tokensOf(line) });
    });
    if (was.length === 0) is.forEach((line, index) => came.push({ file: name, index, tokens: tokensOf(line) }));
  }
  const moved = new Map([...matchLoose(gone, came)].map(([to, from]) => [`${to.file}:${to.index}`, from]));
  const files = [...now].map(([name, code]): CodeFile => {
    const lines = linesOf(code).map((line, index): CodeLine => {
      const shape = shapeOf(line);
      const own = kept.get(name)?.get(index);
      if (own !== undefined) return { kind: "same", from: (wasStart.get(name) ?? 0) + own, shape };
      const other = moved.get(`${name}:${index}`);
      if (other) return { kind: "moved", from: (wasStart.get(other.file) ?? 0) + other.index, shape };
      return { kind: "new", from: null, shape };
    });
    return { name, start: nowStart.get(name) ?? 0, lines };
  });
  return { files, imports: importsOf(now) };
}

export interface Place {
  readonly layer: number;
  readonly row: number;
}

export function placesOf(all: readonly Structure[]): Readonly<Record<string, Place>> {
  const layers = new Map<string, number>();
  const order: string[] = [];
  for (const { files, imports } of all) {
    for (const { name } of files) if (!order.includes(name)) order.push(name);
    const depth = (name: string): number => {
      const by = imports.filter((edge) => edge.to === name);
      return by.length === 0 ? 0 : 1 + Math.max(...by.map((edge) => depth(edge.from)));
    };
    for (const { name } of files) layers.set(name, Math.max(layers.get(name) ?? 0, depth(name)));
  }
  const rows = new Map<number, number>();
  return Object.fromEntries(
    order.map((name) => {
      const layer = layers.get(name) ?? 0;
      const row = rows.get(layer) ?? 0;
      rows.set(layer, row + 1);
      return [name, { layer, row }];
    }),
  );
}
