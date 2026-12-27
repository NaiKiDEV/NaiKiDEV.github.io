import type { Cell } from "./board.ts";
import { linked, within, type Light, type Target } from "./links.ts";
import { VALUE_FILES } from "./model.ts";
import type { FileId, View } from "./project.ts";
import type { Snapshot } from "./state.ts";

export function sameTarget(a: Target | null, b: Target | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function matching(value: string, s: Snapshot): Light[] {
  const re = new RegExp(`(^|[^\\w.])${value.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}($|[^\\w])`);
  const hits = (file: string): number[] => (s.files[file] ?? "").split("\n").flatMap((l, i) => (l.includes("{{") && re.test(l) ? [i + 1] : []));
  const helperLines = new Set(hits("_helpers.tpl"));
  const out = new Set(s.sheet.lines.flatMap((l, i) => (helperLines.has(l.helperLine) ? [i] : [])));
  const paths = new Set(s.sheet.entries.filter((e) => e.path && within(`.${e.path}`, value)).map((e) => e.path));
  return [...hits("deployment.yaml").map((line) => linked(s.sheet, { kind: "tpl", line })), { paths, helpers: new Set(), tpl: new Set(), out, helperLines }];
}

function union<T>(lights: readonly Light[], get: (l: Light) => ReadonlySet<T>): Set<T> {
  return new Set(lights.flatMap((l) => [...get(l)]));
}

export function lightOf(target: Target | null, terms: readonly string[], s: Snapshot, view: View): Light | null {
  const lights: Light[] = [];
  if (target && target.kind !== "revision") lights.push(linked(s.sheet, target.kind === "path" && view === "values" ? { kind: "path", path: `Values.${target.path}` } : target));
  for (const id of terms) {
    const value = id.slice(id.indexOf(":") + 1);
    if (id.startsWith("value:")) lights.push(linked(s.sheet, { kind: "path", path: `Values.${value}` }));
    else if (id.startsWith("tpl:")) lights.push(...matching(value, s));
  }
  if (lights.length === 0) return null;
  const paths = union(lights, (l) => l.paths);
  return {
    paths: view === "values" ? new Set([...paths].filter((p) => p.startsWith("Values.")).map((p) => p.slice(7))) : paths,
    helpers: union(lights, (l) => l.helpers),
    tpl: union(lights, (l) => l.tpl),
    out: union(lights, (l) => l.out),
    helperLines: union(lights, (l) => l.helperLines),
  };
}

export function marksOf(light: Light | null, s: Snapshot, errors: boolean): Map<string, number[]> {
  const found = new Map<string, Set<number>>();
  const add = (file: string, line: number): void => void found.set(file, (found.get(file) ?? new Set()).add(line));
  if (light) {
    const paths = [...light.paths].map((p) => p.replace(/^Values\./, ""));
    for (const file of VALUE_FILES) for (const [p, line] of s.result.lines[file] ?? []) if (paths.some((q) => within(p, q))) add(file, line);
    for (const l of light.tpl) add("deployment.yaml", l);
    for (const l of light.helperLines) add("_helpers.tpl", l);
  } else if (errors) {
    for (const [file, lines] of Object.entries(s.result.marks)) for (const [line, tone] of Object.entries(lines)) if (tone === "error") add(file, Number(line));
    const broken = s.result.stage === "yaml" ? s.sheet.lines[s.sheet.problem - 1]?.tpl : 0;
    if (broken) add("deployment.yaml", broken);
  }
  return new Map([...found].map(([file, lines]) => [file, [...lines].sort((a, b) => a - b)]));
}

export function fileOf(target: Target, s: Snapshot, cell: Cell | null): FileId | null {
  if (target.kind === "tpl") return "deployment.yaml";
  if (target.kind === "helper") return "_helpers.tpl";
  if (target.kind === "out") return s.sheet.lines[target.line]?.helper ? "_helpers.tpl" : "deployment.yaml";
  if (target.kind === "revision") return null;
  const row = s.board.rows.find((r) => r.path === target.path.replace(/^Values\./, ""));
  return ((cell ?? row?.cells[row.winner])?.file as FileId | null | undefined) ?? null;
}
