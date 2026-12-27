import { lineCount, lineDiff, whole, type DiffLine } from "./diff";
import { structureOf, type Structure } from "./lineage";

export type FileStatus = "base" | "new" | "moved" | "edited" | "same" | "removed";

export interface StageText {
  readonly title: string;
  readonly ask: string;
  readonly why: readonly string[];
  readonly show: readonly string[];
  readonly movedFrom?: Readonly<Record<string, string>>;
}

export interface TreeFile {
  readonly name: string;
  readonly status: FileStatus;
  readonly from?: string;
  readonly lines: number;
  readonly added: number;
  readonly gone: number;
}

export interface ShownFile {
  readonly name: string;
  readonly status: FileStatus;
  readonly from?: string;
  readonly code: string;
  readonly diff: readonly DiffLine[];
  readonly added: number;
  readonly removed: number;
}

export interface Stage extends StageText {
  readonly n: number;
  readonly tree: readonly TreeFile[];
  readonly shown: readonly ShownFile[];
  readonly structure: Structure;
  readonly files: number;
  readonly lines: number;
}

type Files = ReadonlyMap<string, string>;

function group(sources: Readonly<Record<string, string>>): Map<number, Map<string, string>> {
  const stages = new Map<number, Map<string, string>>();
  for (const [path, code] of Object.entries(sources)) {
    const match = /stages\/(\d+)\/(.+)$/.exec(path);
    if (!match?.[1] || !match[2]) continue;
    const n = Number(match[1]);
    const files = stages.get(n) ?? new Map<string, string>();
    files.set(match[2], code.replace(/\r\n/g, "\n"));
    stages.set(n, files);
  }
  return stages;
}

function statusOf(name: string, now: Files, before: Files | undefined, text: StageText): FileStatus {
  const was = before?.get(name);
  const is = now.get(name);
  if (!before) return "base";
  if (is === undefined) return "removed";
  if (text.movedFrom?.[name]) return "moved";
  if (was === undefined) return "new";
  return was === is ? "same" : "edited";
}

function treeOf(now: Files, before: Files | undefined, text: StageText): TreeFile[] {
  const names = [...new Set([...now.keys(), ...(before?.keys() ?? [])])].sort();
  return names.map((name) => {
    const status = statusOf(name, now, before, text);
    const code = now.get(name) ?? before?.get(name) ?? "";
    const from = text.movedFrom?.[name];
    const diff = status === "edited" ? lineDiff(before?.get(name) ?? "", code) : [];
    const count = (kind: DiffLine["kind"]) => diff.filter((l) => l.kind === kind).length;
    return { name, status, lines: lineCount(code), added: count("add"), gone: count("del"), ...(from ? { from } : {}) };
  });
}

function shownOf(name: string, now: Files, before: Files | undefined, tree: readonly TreeFile[]): ShownFile {
  const entry = tree.find((f) => f.name === name);
  const code = now.get(name);
  if (!entry || code === undefined) throw new Error(`Nothing to show for ${name}`);
  const old = before?.get(name);
  const diff =
    entry.status === "base"
      ? whole(code, "same")
      : entry.status === "moved"
        ? whole(code, "move")
        : old === undefined
          ? whole(code, "add")
          : lineDiff(old, code);
  return {
    name,
    status: entry.status,
    code,
    diff,
    added: diff.filter((l) => l.kind === "add").length,
    removed: diff.filter((l) => l.kind === "del").length,
    ...(entry.from ? { from: entry.from } : {}),
  };
}

export function buildStages(sources: Readonly<Record<string, string>>, texts: readonly StageText[]): Stage[] {
  const grouped = group(sources);
  return texts.map((text, index) => {
    const n = index + 1;
    const now = grouped.get(n);
    if (!now) throw new Error(`No code for stage ${n}`);
    const before = grouped.get(n - 1);
    const tree = treeOf(now, before, text);
    const live = tree.filter((f) => f.status !== "removed");
    return {
      ...text,
      n,
      tree,
      shown: text.show.map((name) => shownOf(name, now, before, tree)),
      structure: structureOf(now, before),
      files: live.length,
      lines: live.reduce((sum, f) => sum + f.lines, 0),
    };
  });
}
