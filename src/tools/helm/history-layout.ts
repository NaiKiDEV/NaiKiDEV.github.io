import { diffLines, hunks, type Edit } from "./diff.ts";
import type { History, Revision } from "./history.ts";
import type { Result } from "./model.ts";
import { toV, type ANode } from "./values.ts";
import { toYaml } from "./yaml.ts";

export const SLOTS = 7;

export interface Sheetlet {
  readonly number: number;
  readonly state: "deployed" | "superseded" | "failed" | "next" | "never" | "error";
  readonly lines: readonly string[];
  readonly changed: ReadonlySet<number>;
  readonly removed: number;
  readonly copyOf: number;
  readonly applied: boolean;
  readonly result: Result;
}

export interface Row {
  readonly sign: "+" | "-" | " " | "";
  readonly text: string;
}

export interface Rollout {
  readonly sheets: readonly Sheetlet[];
  readonly hidden: number;
}

function linesOf(result: Result): string[] {
  return result.manifest ? result.manifest.replace(/\n$/, "").split("\n") : [];
}

function compare(a: readonly string[], b: readonly string[]): { changed: Set<number>; removed: number } {
  const edits = diffLines(a, b);
  return { changed: new Set(edits.filter((e) => e.kind === "add").map((e) => e.b)), removed: edits.filter((e) => e.kind === "del").length };
}

export function rolloutOf(history: History, candidate: Result | null, stores: boolean): Rollout {
  const sheets: Sheetlet[] = [];
  const add = (r: Pick<Revision, "number" | "copyOf" | "result">, state: Sheetlet["state"]): void => {
    const lines = linesOf(r.result);
    const base = sheets[sheets.length - 1];
    const { changed, removed } = base && lines.length ? compare(base.lines, lines) : { changed: new Set<number>(), removed: 0 };
    sheets.push({ number: r.number, state, lines, changed, removed, copyOf: r.copyOf, applied: state !== "next" && state !== "never" && state !== "error" && history.applied === r.number, result: r.result });
  };
  for (const r of history.revisions) add(r, r.status);
  if (candidate) {
    const last = history.revisions[history.revisions.length - 1]?.number ?? 0;
    const back = candidate.command?.sub === "rollback" ? Number(candidate.command.args[1] ?? 0) || last - 1 : 0;
    add({ number: last + 1, copyOf: candidate.error ? 0 : back, result: candidate }, candidate.error ? "error" : stores ? "next" : "never");
  }
  const hidden = Math.max(0, sheets.length - SLOTS);
  return { sheets: sheets.slice(hidden), hidden };
}

export function comparison(rollout: Rollout, number: number, context = 2): { title: string; rows: Row[] } {
  const at = rollout.sheets.findIndex((s) => s.number === number);
  const s = rollout.sheets[at];
  if (!s) return { title: "", rows: [] };
  const name = s.state === "never" ? "helm template" : `Revision ${s.number}`;
  if (s.state === "error") return { title: "The command fails, so no revision is created", rows: [] };
  const base = rollout.sheets[at - 1];
  if (!base) return { title: `${name}, the first one shown`, rows: s.lines.slice(2).map((text) => ({ sign: "", text })) };
  const edits: Edit[] = diffLines(base.lines, s.lines);
  const rows: Row[] = [];
  for (const [i, h] of hunks(edits, context).entries()) {
    if (i) rows.push({ sign: "", text: "" });
    const parent = context < 2 ? "" : parentOf(s.lines, h.find((e) => e.b >= 0)?.b ?? 0);
    if (parent) rows.push({ sign: "", text: parent });
    for (const e of h) rows.push(e.kind === "add" ? { sign: "+", text: s.lines[e.b] ?? "" } : e.kind === "del" ? { sign: "-", text: base.lines[e.a] ?? "" } : { sign: " ", text: s.lines[e.b] ?? "" });
  }
  return { title: rows.length ? `${name} compared with revision ${base.number}` : `${name} has the same manifest as revision ${base.number}`, rows };
}

function parentOf(lines: readonly string[], at: number): string {
  const depth = (s: string): number => s.length - s.trimStart().length;
  const own = depth(lines[at] ?? "");
  for (let i = at - 1; i >= 2; i--) {
    const l = lines[i] ?? "";
    if (l.trim() && depth(l) < own) return i === at - 1 ? "" : l;
  }
  return "";
}

export function suppliedText(result: Result): string[] {
  if (result.supplied.size === 0) return ["none"];
  const root: ANode = { kind: "map", value: null, items: [], entries: result.supplied, src: { label: "", file: null, detail: "" }, line: 0, over: null };
  return toYaml(toV(root)).trimEnd().split("\n");
}
