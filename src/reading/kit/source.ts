export interface Source {
  readonly name: string;
  readonly repo: string;
  readonly packageName: string;
  readonly version: string;
  readonly tag: string;
  readonly sha: string;
  readonly root: string;
  readonly license: string;
  readonly copyright: string;
}

export interface Excerpt {
  readonly id: string;
  readonly file: string;
  readonly start: number;
  readonly end: number;
  readonly code: string;
}

export type Tone = "ok" | "accent" | "blue" | "violet" | "error" | "teal" | "text";

const GITHUB = "https://github.com";

export function permalink(source: Source, excerpt: Excerpt): string {
  return `${GITHUB}/${source.repo}/blob/${source.sha}/${source.root}/${excerpt.file}#L${excerpt.start}-L${excerpt.end}`;
}

export function treeAtTag(source: Source): string {
  return `${GITHUB}/${source.repo}/tree/${encodeURIComponent(source.tag)}`;
}

export function commitUrl(source: Source): string {
  return `${GITHUB}/${source.repo}/commit/${source.sha}`;
}

export function licenseUrl(source: Source): string {
  return `${GITHUB}/${source.repo}/blob/${source.sha}/LICENSE`;
}

export function lineRef(file: string, line: number): string {
  return `${file}:${line}`;
}

export function lineId(file: string, line: number): string {
  return `src-${file.replace(/[^a-z0-9]+/gi, "-")}-${line}`;
}

export function parseRef(ref: string): { file: string; line: number } {
  const at = ref.lastIndexOf(":");
  return { file: ref.slice(0, at), line: Number(ref.slice(at + 1)) };
}

export type RefPicker<Id extends string> = (id: Id, from: number, to?: number) => readonly string[];

export function refPicker<Id extends string>(excerpts: readonly (Excerpt & { readonly id: Id })[]): RefPicker<Id> {
  return (id, from, to = from) => {
    const excerpt = excerpts.find((e) => e.id === id);
    if (!excerpt) throw new Error(`Unknown excerpt ${id}`);
    if (from < excerpt.start || to > excerpt.end || to < from) {
      throw new Error(`Lines ${from}-${to} are outside ${id} (${excerpt.start}-${excerpt.end})`);
    }
    return Array.from({ length: to - from + 1 }, (_, i) => lineRef(excerpt.file, from + i));
  };
}

export interface RefGroup {
  readonly file: string;
  readonly label: string;
  readonly first: number;
}

export function groupRefs(refs: readonly string[]): readonly RefGroup[] {
  const byFile = new Map<string, number[]>();
  for (const ref of refs) {
    const { file, line } = parseRef(ref);
    byFile.set(file, [...(byFile.get(file) ?? []), line]);
  }
  return [...byFile.entries()].map(([file, lines]) => {
    const sorted = [...new Set(lines)].sort((a, b) => a - b);
    const spans = sorted.reduce<[number, number][]>((acc, line) => {
      const last = acc[acc.length - 1];
      return last && last[1] === line - 1 ? [...acc.slice(0, -1), [last[0], line]] : [...acc, [line, line]];
    }, []);
    const label = spans.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(" ");
    return { file, label, first: sorted[0] ?? 0 };
  });
}
